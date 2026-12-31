#ifndef POCKET_SPEECH_H
#define POCKET_SPEECH_H
#ifdef __cplusplus
extern "C" {
#endif
// 0 success. Voice 0 SLT, 1 RMS. Mono signed 16-bit PCM. count is samples.
// Free the returned buffer after copying. Run on a background queue.
int pocket_speak(const char *text, int voice, short **samples, int *count, int *sample_rate);
void pocket_speech_free(short *samples);
#ifdef __cplusplus
}
#endif
#endif
