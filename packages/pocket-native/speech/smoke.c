#include "pocket_speech.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

static double now_ms(void) {
    struct timespec ts;
    if (clock_gettime(CLOCK_MONOTONIC, &ts) != 0) abort();
    return ts.tv_sec * 1000. + ts.tv_nsec / 1e6;
}

int main(void) {
    int count = 0, hz = 0;
    short *pcm = NULL;
    char too_long[1026];
    memset(too_long, 'x', sizeof(too_long) - 1);
    too_long[sizeof(too_long) - 1] = 0;
    assert(pocket_speak(NULL, 0, &pcm, &count, &hz) < 0);
    assert(pocket_speak("", 0, &pcm, &count, &hz) < 0);
    assert(pocket_speak("test", 2, &pcm, &count, &hz) < 0);
    assert(pocket_speak(too_long, 0, &pcm, &count, &hz) < 0);
    assert(!pcm && !count && !hz);
    pocket_speech_free(NULL);

    for (int k = 0; k < 4; ++k) {
        const int voice = k % 2;
        const double start = now_ms();
        int ret = pocket_speak("A floppy disk was used for storing programs and documents.",
                               voice, &pcm, &count, &hz);
        const double end = now_ms();
        assert(!ret && pcm && count > 0 && hz == 16000);
        int current = 0;
        while (current < count && abs(pcm[current]) < 128) ++current;
        assert(current < count && current <= hz / 40);
        printf("voice=%d pcm_ms=%.1f samples=%d rate=%d lead_ms=%.1f\n",
               voice, end - start, count, hz, current * 1000. / hz);
        pocket_speech_free(pcm);
        pcm = NULL;
    }
    return 0;
}
