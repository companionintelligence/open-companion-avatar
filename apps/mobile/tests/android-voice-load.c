// Standalone disposable Android emulator fixture. Never link into an APK.
#include <errno.h>
#include <inttypes.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/system_properties.h>
#include <time.h>
#include <unistd.h>

enum { THREADS = 3, BUSY_MS = 32, PERIOD_MS = 40, LIMIT_MS = 130000 };
#define MS 1000000LL

static pthread_barrier_t ready;
static atomic_int done;
static int64_t cpu[THREADS];

static int64_t now(clockid_t clock) {
    struct timespec t;
    if (clock_gettime(clock, &t)) _Exit(1);
    return (int64_t)t.tv_sec * 1000000000 + t.tv_nsec;
}

static void *worker(void *arg) {
    int index = (int)(intptr_t)arg;
    volatile uint32_t value = index + 1;
    pthread_barrier_wait(&ready);
    pthread_barrier_wait(&ready);  // Wait for main to record the start time.
    int64_t start = now(CLOCK_THREAD_CPUTIME_ID);
    while (!atomic_load(&done)) {
        int64_t tick = now(CLOCK_MONOTONIC);
        do {
            for (int i = 0; i < 8000; i++) value = value * 1664525u + 1013904223u;
        } while (now(CLOCK_MONOTONIC) < tick + BUSY_MS * MS);
        int64_t next = tick + PERIOD_MS * MS;
        struct timespec wake = {next / 1000000000, next % 1000000000};
        int error;
        do {
            error = clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &wake, NULL);
        } while (error == EINTR);
        if (error) _Exit(1);
    }
    cpu[index] = now(CLOCK_THREAD_CPUTIME_ID) - start;
    return NULL;
}

static int emulator(const char *key) {
    char value[PROP_VALUE_MAX];
    return __system_property_get(key, value) == 1 && value[0] == '1';
}

int main(int argc, char **argv) {
    if (!emulator("ro.kernel.qemu") && !emulator("ro.boot.qemu")) return 2;
    const char prefix[] = "/data/local/tmp/voice19.";
    if (argc != 2 || strncmp(argv[1], prefix, sizeof(prefix) - 1)) return 3;
    const char *name = argv[1] + sizeof(prefix) - 1;
    if (!*name || name[strspn(name, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-")] ||
        !access(argv[1], F_OK) || errno != ENOENT) return 3;

    if (pthread_barrier_init(&ready, NULL, THREADS + 1)) return 4;
    pthread_t threads[THREADS];
    for (int i = 0; i < THREADS; i++) {
        if (pthread_create(&threads[i], NULL, worker, (void *)(intptr_t)i)) return 4;
    }
    pthread_barrier_wait(&ready);
    int64_t start = now(CLOCK_MONOTONIC);
    pthread_barrier_wait(&ready);
    printf("ready %d %" PRId64 "\n", getpid(), (int64_t)(now(CLOCK_REALTIME) / MS));
    fflush(stdout);
    while (now(CLOCK_MONOTONIC) - start < LIMIT_MS * MS && access(argv[1], F_OK)) {
        if (errno != ENOENT) return 5;
        usleep(120000);
    }
    atomic_store(&done, 1);
    int64_t total = 0;
    for (int i = 0; i < THREADS; i++) {
        if (pthread_join(threads[i], NULL)) return 6;
        total += cpu[i];
    }
    int64_t elapsed = now(CLOCK_MONOTONIC) - start;
    printf("elapsedMs=%lld cpuMs=%lld equivalentCores=%.3f endMs=%lld\n",
           elapsed / MS, total / MS, total / (double)elapsed, now(CLOCK_REALTIME) / MS);
    return 0;
}
