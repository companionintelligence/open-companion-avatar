// Android QA only. Use a disposable test copy, never an installed package.
// Runs without launching an activity, mic, speaker or network connection.
#include "pocket_native.h"
#include "speech/pocket_speech.h"
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>
#include <fcntl.h>
#include <sys/mman.h>
#include <unistd.h>

static double now() {
    using namespace std::chrono;
    return duration<double, std::milli>(steady_clock::now().time_since_epoch()).count();
}

int main(int argc, char **argv) {
    if (argc < 3) return 2;
    setvbuf(stdout, nullptr, _IONBF, 0);
    std::string path(argv[1]);
    int threads = std::atoi(argv[2]);
    if (threads < 1 || threads > 8) return 2;
    if (argc > 3 && std::string(argv[3]) == "cold") {
        int fd = open(path.substr(0, path.rfind('@')).c_str(), O_RDONLY | O_NOFOLLOW);
        if (fd < 0) return 3;
        auto size = lseek(fd, 0, SEEK_END);
        if (size <= 0) return 3;
        auto page = sysconf(_SC_PAGESIZE);
        std::vector<unsigned char> resident((size+page-1)/page);
        if (fsync(fd) || posix_fadvise(fd, 0, 0, POSIX_FADV_DONTNEED)) return 4;
        void *p = mmap(nullptr, size, PROT_READ, MAP_PRIVATE, fd, 0);
        if (p == MAP_FAILED || mincore(p, size, resident.data())) return 5;
        auto pages = std::count_if(resident.begin(), resident.end(), [](auto b){return b & 1;});
        printf("resident=%ld/%zu\n", (long)pages, resident.size());
        munmap(p,size);
        close(fd);
    }
    const char *role = "You are June, an AI guide. Answer briefly.";
    const char *questions[] = {"What is the capital of Italy?", "Which country is it in?"};
    double start = now();
    auto *s = pocket_open(argv[1], threads);
    if (!s) return 6;
    double loaded = now();
    printf("threads=%d open_ms=%.1f\n",threads,loaded-start);
    if (argc > 4 && pocket_prepare(s, role)) return 7;
    for (int turn=0;turn<2;++turn) {
        double submit = now();
        if (pocket_begin(s,role,questions[turn],32)) return 8;
        double token = 0;
        std::string answer;
        for (;;) {
            char out[4096];
            int n = pocket_next(s,out,sizeof(out));
            if (n<0) return 9;
            if (!n) break;
            if (!token) token = now();
            answer.append(out,n);
        }
        double text = now();
        short *pcm = nullptr;
        int count = 0, rate = 0;
        if (answer.empty() || pocket_speak(answer.c_str(),turn,&pcm,&count,&rate) || rate <= 0) return 10;
        double ready = now();
        int skip = 0;
        while (skip<count && std::abs((int)pcm[skip]) < 492) ++skip;
        if (skip==count) return 11;
        pocket_speech_free(pcm);
        double voice = ready + skip * 1000.0 / rate;
        printf("turn=%d prefill_ms=%.1f token_ms=%.1f text_ms=%.1f tts_ms=%.1f reply_ms=%.1f total_ms=%.1f answer=%s\n",
            turn+1, turn ? 0.0 : submit-loaded,token-submit,text-submit,ready-text,voice-submit,
            voice-(turn ? submit : start),answer.c_str());
    }
    pocket_close(s);
    return 0;
}
