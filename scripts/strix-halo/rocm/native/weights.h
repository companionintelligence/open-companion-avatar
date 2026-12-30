// Fixed profile. Only load graphs and weights that you exported locally.
#pragma once
#include <ATen/ops/from_file.h>
#include <filesystem>
#include <sys/mman.h>
#include <cstring>
#include <sstream>
#include <unordered_set>

namespace {
using Fetch = void*(*)(const char*, size_t*);
Fetch preload = nullptr;
void attach_weights(Module& graph, const std::string& prefix) {
    auto descriptor = prefix + ".tsv", blob = prefix + ".raw";
    if (!preload && !std::filesystem::exists(descriptor) && !std::filesystem::exists(blob)) return;
    check_private(descriptor);
    const char* mode = std::getenv("HALO_MAP_WEIGHTS");
    size_t length;
    Tensor mapped;
    if (preload) {
        void* arena = preload(prefix.c_str(), &length);
        TORCH_CHECK(arena && length && length <= (4ULL << 30), "invalid staged weights");
        mapped = at::from_blob(arena, {static_cast<int64_t>(length)}, [length](void* p) {
            munmap(p, length);
        }, at::kByte);
        mode = "huge";
    } else {
        check_private(blob);
        length = std::filesystem::file_size(blob);
        TORCH_CHECK(length > 0 && length <= (4ULL << 30), "bad weight file size");
        mapped = at::from_file(blob, false, static_cast<int64_t>(length), at::kByte);
        // On this unified-memory device, pinning an enormous private file
        // mapping can serialize page faults in the HIP driver. Use a bounded
        // parallel copy into anonymous pages and request THP on that region only.
        if (mode && !std::strcmp(mode, "huge")) {
            void* arena = mmap(nullptr, length, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
            TORCH_CHECK(arena != MAP_FAILED, "weight staging failed");
            // THP is a hint. Ordinary pages are also valid on other kernels.
            (void)madvise(arena, length, MADV_HUGEPAGE);
            auto data = at::from_blob(arena, {static_cast<int64_t>(length)}, [length](void* p) {
                munmap(p, length);
            }, at::kByte);
            std::vector<std::future<void>> jobs;
            constexpr size_t chunk = 512UL << 20;
            for (size_t off = 0; off < length; off += chunk) {
                jobs.emplace_back(std::async(std::launch::async, [&, off] {
                    std::memcpy(data.data_ptr<uint8_t>() + off, mapped.data_ptr<uint8_t>() + off,
                                std::min<size_t>(length - off, chunk));
                }));
            }
            for (auto& job : jobs) job.get();
            mapped = data;
        }
    }
    Tensor bytes;
    if (mode && (!std::strcmp(mode, "huge") || !std::strcmp(mode, "1"))) {
        auto host = mapped.data_ptr();
        TORCH_CHECK(hipHostRegister(host, length, hipHostRegisterMapped) == hipSuccess,
                    "cannot pin weights");
        void* ptr = nullptr;
        auto status = hipHostGetDevicePointer(&ptr, host, 0);
        if (status != hipSuccess) {
            (void)hipHostUnregister(host);
            TORCH_CHECK(false, "cannot obtain mapped device pointer");
        }
        bytes = at::from_blob(ptr, {static_cast<int64_t>(length)}, [mapped, host](void*) {
            (void)hipHostUnregister(host);
        }, at::TensorOptions().device(gpu).dtype(at::kByte));
    } else {
        bytes = mapped.to(gpu);
    }
    std::unordered_set<std::string> wanted;
    for (auto p : graph.named_parameters()) wanted.insert(p.name);
    for (auto p : graph.named_buffers()) wanted.insert(p.name);
    std::ifstream rows(descriptor);
    std::string line;
    int64_t end = 0;
    while (std::getline(rows, line)) {
        std::istringstream row(line);
        std::string key, kind;
        int64_t offset;
        TORCH_CHECK(row >> key >> kind >> offset && wanted.erase(key) == 1, "invalid weight name");
        TORCH_CHECK(kind == "bf16" || kind == "f32" || kind == "i64", "invalid weight dtype");
        auto dtype = kind == "bf16" ? at::kBFloat16 : kind == "f32" ? at::kFloat : at::kLong;
        int64_t size = c10::elementSize(dtype);
        TORCH_CHECK(offset == (end + 255) / 256 * 256 && offset < bytes.numel(), "invalid weight offset");
        int64_t dim;
        std::vector<int64_t> shape;
        while (row >> dim) {
            TORCH_CHECK(dim > 0 && dim <= (bytes.numel() - offset) / size && shape.size() < 10,
                        "invalid weight dimensions");
            size *= dim;
            shape.push_back(dim);
        }
        TORCH_CHECK(row.eof() && size <= bytes.numel() - offset, "invalid weight length");
        auto tensor = bytes.narrow(0, offset, size).view(dtype).view(shape);
        auto owner = graph;
        size_t dot;
        while ((dot = key.find('.')) != std::string::npos) {
            owner = owner.attr(key.substr(0, dot)).toModule();
            key.erase(0, dot + 1);
        }
        TORCH_CHECK(owner.attr(key).toTensor().scalar_type() == dtype, "unexpected weight dtype");
        owner.setattr(key, tensor);
        end = offset + size;
    }
    TORCH_CHECK(rows.eof() && wanted.empty() && bytes.numel() == end, "incomplete weights");
}
} // namespace
