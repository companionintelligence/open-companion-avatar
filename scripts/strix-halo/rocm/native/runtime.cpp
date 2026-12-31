// Trusted local artifacts only. Fixed FlashHead Lite 512x512 inference worker.
// stdin: turn code (0 continue, 1 reset, 2-255 reseed), then 8 s of normalized mono float32 at 16 kHz.
// stdout: 16 packed RGB frames per request. No model or frame cache between runs.
#include <torch/script.h>
#include <torch/csrc/jit/runtime/graph_executor.h>
#include <ATen/Context.h>
#include <ATen/Parallel.h>
#include <c10/hip/HIPStream.h>
#include <chrono>
#include <fstream>
#include <future>
#include <iostream>
#include <sys/stat.h>
#include <unistd.h>

hipError_t launch_rope(const void*, const void*, const float*, const float*, void*,
                       int, int, float, hipStream_t);

namespace {
using at::Tensor;
using Clock = std::chrono::steady_clock;
using Module = torch::jit::Module;
constexpr int samples = 128000;
constexpr int bytes = 16 * 512 * 512 * 3;
const at::Device gpu(at::kCUDA, 0);

Tensor rotate(const Tensor& x, const Tensor& w, const Tensor& cos, const Tensor& sin, double eps) {
    for (const Tensor* t : {&x, &w, &cos, &sin})
        TORCH_CHECK(t->device() == gpu && t->is_contiguous(), "bad RoPE input layout");
    TORCH_CHECK(x.dim() == 2 && x.size(0) == 1024 && x.size(1) == 1536 && w.numel() == 1536 &&
                cos.sizes() == sin.sizes() && cos.numel() == x.size(0) * 64 &&
                w.scalar_type() == at::kBFloat16 && x.scalar_type() == at::kBFloat16,
                "unexpected token shape or type");
    auto out = at::empty_like(x);
    auto err = launch_rope(x.data_ptr(), w.data_ptr(), cos.data_ptr<float>(), sin.data_ptr<float>(),
                           out.data_ptr(), x.size(0), x.stride(0), eps, c10::hip::getCurrentHIPStream().stream());
    TORCH_CHECK(err == hipSuccess, hipGetErrorString(err));
    return out;
}

TORCH_LIBRARY(flash_head, m) {
    m.def("rmsnorm_rope(Tensor x, Tensor w, Tensor cos, Tensor sin, float eps) -> Tensor", &rotate);
}

double ms(Clock::time_point start) {
    return std::chrono::duration<double, std::milli>(Clock::now() - start).count();
}

void check_private(const std::string& path, bool dir = false) {
    struct stat s{};
    TORCH_CHECK(!lstat(path.c_str(), &s) && s.st_uid == geteuid() &&
                !(s.st_mode & 077) && (dir ? S_ISDIR(s.st_mode) : S_ISREG(s.st_mode)),
                "expected private directory and owner-only model files");
}

} // namespace
#include "weights.h"
namespace {
int run(const std::string& path, bool encode) {
    auto begin = Clock::now();
    bool profile = std::getenv("HALO_NATIVE_PROFILE") != nullptr;
    check_private(path, true);
    c10::InferenceMode guard;
    at::set_num_threads(4);
    auto& context = at::globalContext();
    context.setSDPUseFlash(false);
    context.setSDPUseMemEfficient(false);
    context.setAllowFP16BF16ReductionMathSDP(true);
    torch::jit::setGraphExecutorOptimize(false);
    torch::jit::getProfilingMode() = false;
    auto load = [&](std::string name) {
        c10::InferenceMode local;
        torch::jit::setGraphExecutorOptimize(false);
        auto file = path + "/" + name + ".pt";
        check_private(file);
        auto graph = torch::jit::load(file);
        if (profile) fprintf(stderr, "%s_graph_ms %.2f\n", name.c_str(), ms(begin));
        attach_weights(graph, path + "/" + name);
        graph.eval();
        if (profile) fprintf(stderr, "%s_loaded_ms %.2f\n", name.c_str(), ms(begin));
        return graph;
    };
    auto dit_future = std::async(std::launch::async, load, "dit");
    auto decoder_future = std::async(std::launch::async, load, "decoder");
    auto audio_future = std::async(std::launch::async, load, "audio");
    hipDeviceProp_t info{};
    TORCH_CHECK(hipGetDeviceProperties(&info, 0) == hipSuccess &&
                std::string(info.gcnArchName).substr(0,7) == "gfx1151", "expected gfx1151");
    if (profile) fprintf(stderr, "hip_ready_ms %.2f\n", ms(begin));
    auto file = path + (encode ? "/portrait.rgb" : "/reference.bf16");
    check_private(file);
    auto input = encode ? at::empty({512, 512, 3}, at::kByte)
                        : at::empty({128, 4, 16, 16}, at::kBFloat16);
    std::ifstream raw(file, std::ios::binary);
    TORCH_CHECK(raw.read(static_cast<char*>(input.data_ptr()), input.nbytes()) && raw.peek() == EOF,
                "invalid reference length");
    // GPU weights and the optional portrait encode can overlap the first
    // audio request. Only diffusion depends on the portrait and the seed.
    auto portrait = std::async(std::launch::async, [&] {
        c10::InferenceMode local;
        torch::jit::setGraphExecutorOptimize(false);
        Tensor ref;
        if (encode) {
            auto encoder = load("encoder");
            at::manual_seed(71);
            ref = encoder.forward({input.to(gpu)}).toTensor();
        } else {
            ref = input.to(gpu);
        }
        TORCH_CHECK(ref.sizes() == at::IntArrayRef({128,4,16,16}) && ref.scalar_type() == at::kBFloat16 &&
                    at::isfinite(ref).all().item<bool>(), "invalid reference");
        fprintf(stderr, "reference_ready_ms %.2f\n", ms(begin));
        return ref;
    });
    auto audio = audio_future.get();
    Tensor ref, t0, t1;
    Tensor motion;
    std::optional<Module> dit, decoder;
    auto pcm = at::empty({samples}, at::kFloat);
    while (true) {
        int reset = std::cin.get();
        if (reset == EOF) break;
        TORCH_CHECK(reset >= 0 && (reset || motion.defined()), "expected turn start or continuation");
        TORCH_CHECK(std::cin.read(static_cast<char*>(pcm.data_ptr()), pcm.nbytes()), "short audio");
        TORCH_CHECK(at::isfinite(pcm).all().item<bool>(), "non-finite audio");
        auto start = Clock::now();
        auto embedding = audio.forward({pcm.to(gpu)}).toTensor();
        auto a = ms(start);
        if (!ref.defined()) {
            ref = portrait.get();
            t0 = at::full({1}, 1000., ref.options().dtype(at::kFloat));
            t1 = at::full({1}, 5000./6., t0.options());
        }
        if (reset) {
            at::manual_seed(reset == 1 ? 71 : reset);
            motion = ref.narrow(1, 0, 2).clone();
        }
        if (!dit) dit.emplace(dit_future.get());
        auto b = ms(start);
        motion.select(1, 0).lerp_(ref.select(1, 0), 0.05);
        motion.select(1, 1).lerp_(ref.select(1, 1), 0.60);
        auto x = at::randn_like(ref);
        for (int i = 0; i < 2; i++) {
            x.narrow(1, 0, 2).copy_(motion);
            auto flow = dit->forward({x, i ? t1 : t0, embedding, ref}).toTensor();
            x = at::add(x, flow, i ? -5./6. : -1.);
            if (!i) x = at::lerp(x, at::randn_like(x), 5./6.);
        }
        x.narrow(1, 0, 2).copy_(motion);
        auto c = ms(start);
        if (!decoder) decoder.emplace(decoder_future.get());
        auto frames = decoder->forward({x}).toTensor();
        TORCH_CHECK(frames.sizes() == at::IntArrayRef({16,512,512,3}) && frames.scalar_type() == at::kByte,
                    "invalid decoded RGB");
        auto rgb = frames.contiguous().cpu();
        auto elapsed = ms(start);
        std::cout.write(static_cast<char*>(rgb.data_ptr()), bytes).flush();
        if (!std::cout) return 1;
        motion = x.narrow(1, 2, 2).clone();
        if (profile) std::cerr << "audio_submit " << a << " prerequisites " << b-a << " dit_submit " << c-b << " remaining_sync "
                  << elapsed-c << " render " << elapsed << " wall " << ms(begin) << '\n';
    }
    return 0;
}
} // namespace

#ifdef HALO_SHARED
extern "C" int halo_run(int argc, char** argv, Fetch fetch) {
    preload = fetch;
#else
int main(int argc, char** argv) {
#endif
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);
    if (argc == 2 && std::string(argv[1]) == "--check") return 0;
    try {
        TORCH_CHECK(argc == 2 || (argc == 3 && std::string(argv[2]) == "--encode"),
                    "usage: halo private-export-directory [--encode]");
        return run(argv[1], argc == 3);
    } catch (const std::exception& e) {
        std::cerr << "halo: " << e.what() << '\n';
        return 1;
    }
}
