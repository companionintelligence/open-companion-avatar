// Optional Linux launcher. Fill the private model's anonymous CPU pages while
// the dynamic linker resolves the ROCm engine. No shared caches or services.
#include <algorithm>
#include <atomic>
#include <sstream>
#include <cstdlib>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <dlfcn.h>
#include <fcntl.h>
#include <filesystem>
#include <future>
#include <immintrin.h>
#include <map>
#include <memory>
#include <stdexcept>
#include <sys/mman.h>
#include <sys/stat.h>
#include <thread>
#include <unistd.h>
#include <vector>

namespace {
using Clock = std::chrono::steady_clock;
const auto begin = Clock::now();
void mark(const std::string& name) {
    if (std::getenv("HALO_NATIVE_PROFILE")) {
        auto ms = std::chrono::duration<double, std::milli>(Clock::now() - begin).count();
        std::fprintf(stderr, "%s_ms %.2f\n", name.c_str(), ms);
    }
}

// Start the HSA driver while the independent CK and Torch libraries link.
// Balance our HSA reference even if the model or shared engine fails to load.
// Starting HIP itself here would overlap its kernel registration with dlopen.
class HsaStartup {
    using StatusFn = unsigned (*)();
    void* hsa = nullptr;
    StatusFn release = nullptr;
    std::future<unsigned> pending;
    bool acquired = false;
public:
    void start() {
        // The staged worker also builds on systems with only the HIP headers.
        const auto root = std::filesystem::path(std::getenv("HALO_CK_LIBRARY")).parent_path();
        hsa = dlopen((root / "libhsa-runtime64.so.1").c_str(), RTLD_LAZY | RTLD_LOCAL);
        if (!hsa) throw std::runtime_error(dlerror());
        auto init = reinterpret_cast<StatusFn>(dlsym(hsa, "hsa_init"));
        release = reinterpret_cast<StatusFn>(dlsym(hsa, "hsa_shut_down"));
        if (!init || !release) throw std::runtime_error("missing HSA runtime entry points");
        pending = std::async(std::launch::async, init);
    }
    void finish() {
        if (!pending.valid()) return;
        acquired = pending.get() == 0;
        if (!acquired) throw std::runtime_error("HSA initialization failed");
        mark("hsa_join");
    }
    ~HsaStartup() {
        if (pending.valid()) acquired = pending.get() == 0;
        if (acquired) (void)release();
        if (hsa) (void)dlclose(hsa);
    }
};

struct File {
    int fd;
    ~File() { if (fd >= 0) close(fd); }

    void read(void* data, size_t length, size_t offset) const {
        auto p = static_cast<uint8_t*>(data);
        while (length) {
            auto n = pread(fd, p, std::min<size_t>(length, 4UL << 20), offset);
            if (n == -1 && errno == EINTR) continue;
            if (n <= 0) throw std::runtime_error("short weight read");
            p += n;
            length -= n;
            offset += n;
        }
    }
};

// Optional private ELF page reads. A plan never supplies a path for dlopen.
// Pin the files under the CK directory with openat before issuing any reads.
struct Prefetch {
    struct Span { const File* file; size_t offset, length; };
    struct Entry { File file{-1}; size_t size = 0; };
    std::map<std::string, Entry> files;
    std::vector<Span> spans;
    std::atomic_size_t next{0};
    std::vector<std::future<void>> jobs; // joined before the files are closed

    static size_t check(int fd, bool directory = false) {
        struct stat st{};
        if (fd < 0 || fstat(fd, &st) || st.st_uid != geteuid() || (st.st_mode & 077) ||
            (directory ? !S_ISDIR(st.st_mode) :
             (!S_ISREG(st.st_mode) || st.st_nlink != 1 || st.st_size <= 0 || st.st_size > (4LL << 30))))
            throw std::runtime_error("prefetch requires owner-only private files and directory");
        return st.st_size;
    }

    void start(const std::filesystem::path& dir) {
        auto ck = std::getenv("HALO_CK_LIBRARY");
        if (!ck || !std::filesystem::path(ck).is_absolute())
            throw std::runtime_error("prefetch requires an absolute private CK path");
        auto root = std::filesystem::path(ck).parent_path();
        if (std::filesystem::canonical(root) != root)
            throw std::runtime_error("prefetch requires a canonical library directory");
        constexpr int flags = O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK;
        File base{open(root.c_str(), flags | O_DIRECTORY)};
        check(base.fd, true);
        File plan{open((dir / "prefetch.tsv").c_str(), flags)};
        auto length = check(plan.fd);
        if (length > (512 << 10)) throw std::runtime_error("oversized prefetch plan");
        std::string text(length, 0);
        plan.read(text.data(), length, 0);
        std::istringstream lines(text);
        std::string line;
        size_t total = 0;
        while (std::getline(lines, line)) {
            std::istringstream row(line);
            std::string name, extra;
            size_t pos, n;
            if (!(row >> name >> pos >> n) || row >> extra || name.size() > 255 ||
                name.rfind("lib", 0) != 0 || name.find(".so") == std::string::npos ||
                name.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.+-")
                    != std::string::npos ||
                !n || n > (1 << 20) || (total += n) > (1UL << 30) || spans.size() >= 4096)
                throw std::runtime_error("invalid prefetch row or budget");
            auto& entry = files[name];
            if (entry.file.fd < 0) {
                if (files.size() > 128) throw std::runtime_error("too many prefetch libraries");
                entry.file.fd = openat(base.fd, name.c_str(), flags);
                entry.size = check(entry.file.fd);
                (void)posix_fadvise(entry.file.fd, 0, 0, POSIX_FADV_RANDOM);
            }
            // mincore reports complete pages, even for an object's last partial page.
            if (pos >= entry.size || n > entry.size - pos + 4095)
                throw std::runtime_error("prefetch span outside library");
            spans.push_back({&entry.file, pos, std::min(n, entry.size - pos)});
        }
        if (spans.empty() || !files.count(std::filesystem::path(ck).filename().string()))
            throw std::runtime_error("prefetch plan must cover the private CK library");
        // Optionally read the precompiled kernels from a dedicated private
        // XDG cache. The system compiler cache is never considered by default.
        auto kernels = std::getenv("HALO_COMGR_PREFETCH");
        if (kernels && !std::strcmp(kernels, "1")) {
            auto xdg = std::getenv("XDG_CACHE_HOME");
            if (!xdg || !std::filesystem::path(xdg).is_absolute() ||
                std::filesystem::canonical(xdg) != xdg)
                throw std::runtime_error("COMGR prefetch requires a private absolute XDG_CACHE_HOME");
            File cache{open(xdg, flags | O_DIRECTORY)};
            check(cache.fd, true);
            File comgr{openat(cache.fd, "comgr", flags | O_DIRECTORY)};
            check(comgr.fd, true);
            size_t count = 0, bytes = 0;
            auto path = std::filesystem::path("/proc/self/fd") / std::to_string(comgr.fd);
            for (const auto& item : std::filesystem::directory_iterator(path)) {
                const auto name = item.path().filename().string();
                if (name == "llvmcache.timestamp") continue;
                if (name.size() != 74 || name.rfind("llvmcache-", 0) != 0 ||
                    name.find_first_not_of("0123456789abcdef", 10) != std::string::npos ||
                    ++count > 128)
                    throw std::runtime_error("unexpected private COMGR cache entry");
                auto& entry = files[name];
                entry.file.fd = openat(comgr.fd, name.c_str(), flags);
                entry.size = check(entry.file.fd);
                if ((bytes += entry.size) > (256UL << 20) || total + bytes > (1UL << 30))
                    throw std::runtime_error("COMGR prefetch over budget");
                for (size_t pos = 0; pos < entry.size; pos += 1 << 20) {
                    if (spans.size() >= 4096) throw std::runtime_error("too many prefetch spans");
                    spans.push_back({&entry.file, pos, std::min<size_t>(1 << 20, entry.size - pos)});
                }
            }
            if (!count) throw std::runtime_error("empty private COMGR cache");
        }
        for (size_t i = 0; i < 12 && i < spans.size(); ++i) {
            jobs.emplace_back(std::async(std::launch::async, [this] {
                std::vector<uint8_t> scratch(1 << 20);
                for (;;) {
                    auto j = next.fetch_add(1, std::memory_order_relaxed);
                    if (j >= spans.size()) break;
                    const auto& span = spans[j];
                    span.file->read(scratch.data(), span.length, span.offset);
                }
            }));
        }
    }

    void finish() {
        for (auto& job : jobs) job.get();
        files.clear();
        if (!jobs.empty()) mark("prefetch_join");
    }
};

struct Unmap {
    size_t length;
    void operator()(uint8_t* p) const { munmap(p, length); }
};
using Buffer = std::unique_ptr<uint8_t, Unmap>;
struct Block { float scale; int8_t values[64]; };
struct Header { uint64_t length, width, count, tail; };
static_assert(sizeof(Block) == 68 && sizeof(Header) == 32);

void unpack(const Block& block, uint8_t* target, size_t width) {
    if (!(block.scale > 0 && std::isfinite(block.scale)))
        throw std::runtime_error("invalid weight scale");
    auto scale = _mm512_set1_ps(block.scale);
    for (int i = 0; i < 64; i += 16) {
        auto src = reinterpret_cast<const __m128i*>(block.values + i);
        auto x = _mm512_cvtepi8_epi32(_mm_loadu_si128(src));
        auto y = _mm512_mul_ps(_mm512_cvtepi32_ps(x), scale);
        if (width == 2)
            _mm256_storeu_si256(reinterpret_cast<__m256i*>(target + 2*i), (__m256i)_mm512_cvtneps_pbh(y));
        else
            _mm512_storeu_ps(target + 4*i, y);
    }
}

Buffer read_weights(const std::string& base, int threads, int delay, bool cold) {
    if (delay) std::this_thread::sleep_for(std::chrono::milliseconds(delay));
    auto file = base + ".q8";
    bool quantized = std::filesystem::exists(file);
    if (!quantized) file = base + ".raw";
    File input{open(file.c_str(), O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK)};
    struct stat st{};
    if (input.fd < 0 || fstat(input.fd, &st) || !S_ISREG(st.st_mode) ||
        st.st_uid != geteuid() || (st.st_mode & 077) || st.st_size <= 0 || st.st_size > (4LL << 30))
        throw std::runtime_error("expected a private local weight file");
    const size_t length = st.st_size;
    Header h{length, 1, length, 0};
    if (quantized) {
        input.read(&h, sizeof(h), 0);
        bool audio = std::filesystem::path(base).filename() == "audio";
        if (h.width != (audio ? 4 : 2) || !h.count || h.count > length / sizeof(Block) ||
            h.tail > 2048 || h.count*sizeof(Block) + h.tail + sizeof(h) != length ||
            h.count*64*h.width + h.tail != h.length || h.length > (4ULL << 30))
            throw std::runtime_error("invalid Q8 header");
    }
    auto p = mmap(nullptr, h.length, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (p == MAP_FAILED) throw std::runtime_error("unable to allocate private weight arena");
    Buffer data(static_cast<uint8_t*>(p), Unmap{h.length});
    // On a fragmented UMA system THP faults can block cold reads behind
    // synchronous compaction. Preserve the regular resident launcher's hint.
    (void)madvise(p, h.length, cold ? MADV_NOHUGEPAGE : MADV_HUGEPAGE);
    std::vector<std::future<void>> jobs;
    for (int i = 0; i < threads; ++i) {
        jobs.emplace_back(std::async(std::launch::async, [&, i] {
            size_t pos = h.count*i/threads, end = h.count*(i+1)/threads;
            if (!quantized) return input.read(data.get() + pos, end - pos, pos);
            std::vector<Block> blocks(16384);
            while (pos < end) {
                auto n = std::min(blocks.size(), end - pos);
                input.read(blocks.data(), n*sizeof(Block), sizeof(h) + pos*sizeof(Block));
                for (size_t j = 0; j < n; ++j)
                    unpack(blocks[j], data.get() + (pos+j)*64*h.width, h.width);
                pos += n;
            }
        }));
    }
    for (auto& job : jobs) job.get();
    if (h.tail) input.read(data.get() + h.length - h.tail, h.tail, length - h.tail);
    mark(std::filesystem::path(base).filename().string() + "_read");
    return data;
}

std::map<std::string, std::future<Buffer>> tasks;
void* fetch(const char* path, size_t* size) {
    auto data = tasks.at(path).get();
    *size = data.get_deleter().length;
    return data.release();
}
} // namespace

int main(int argc, char** argv) {
    try {
        bool checking = argc == 3 && !std::strcmp(argv[1], "--check");
        bool probe = argc == 2 && !std::strcmp(argv[1], "--check-prefetch");
        auto mode = std::getenv("HALO_PREFETCH");
        bool cold = !checking && mode && !std::strcmp(mode, "1");
        auto dir = std::filesystem::canonical("/proc/self/exe").parent_path();
        Prefetch prefetch;
        if (cold) prefetch.start(dir);
        if (probe) {
            if (!cold) throw std::runtime_error("set HALO_PREFETCH=1 for a private read probe");
            prefetch.finish();
            return 0;
        }
        if (!checking) {
            struct stat s{};
            if (!(argc == 2 || (argc == 3 && !std::strcmp(argv[2], "--encode"))) ||
                lstat(argv[1], &s) || !S_ISDIR(s.st_mode) || s.st_uid != geteuid() || (s.st_mode & 077))
                throw std::runtime_error("usage: halo-staged private-profile [--encode]");
            auto stage = [&](std::string name, int threads, int delay) {
                auto stem = std::string(argv[1]) + "/" + name;
                tasks[stem] = std::async(std::launch::async, read_weights, stem, threads, delay, cold);
            };
            // Stagger the big reads to give audio and portrait encoding first use of the SSD.
            stage("audio", 3, cold ? 160 : 0);
            if (argc == 3) stage("encoder", 4, cold ? 190 : 0);
            stage("dit", 8, cold ? 340 : 170);
            stage("decoder", 2, cold ? 570 : 480);
        }
        // Only the private benchmark has a verified library root. The
        // load-only checks and the resident path need no early driver.
        HsaStartup driver;
        if (cold) driver.start();
        auto engine = checking ? std::filesystem::path(argv[2]) : dir / "halo-engine.so";
        if (auto ck = std::getenv("HALO_CK_LIBRARY"))
            if (!dlopen(ck, RTLD_LAZY | RTLD_GLOBAL)) throw std::runtime_error(dlerror());
        mark("ck");
        auto lib = dlopen(engine.c_str(), RTLD_LAZY | RTLD_GLOBAL);
        if (!lib) throw std::runtime_error(dlerror());
        using Run = int(*)(int, char**, decltype(&fetch));
        auto run = reinterpret_cast<Run>(dlsym(lib, "halo_run"));
        if (!run) throw std::runtime_error(dlerror());
        if (checking) return 0;
        mark("linked");
        driver.finish();
        // Keep prefetch concurrent with graph and driver initialization.
        auto result = run(argc, argv, fetch);
        prefetch.finish();
        return result;
    } catch (const std::exception& e) {
        std::fprintf(stderr, "staged: %s\n", e.what());
        return 1;
    }
}
