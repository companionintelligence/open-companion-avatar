#include "pocket_speech.h"
#include "flite.h"
#include <pthread.h>
#include <stdlib.h>
#include <string.h>
extern cst_voice *register_cmu_us_slt(const char *);
extern cst_voice *register_cmu_us_rms(const char *);
static pthread_mutex_t gate=PTHREAD_MUTEX_INITIALIZER;
static cst_voice *voices[2];
static int ready;
void pocket_speech_free(short *samples) { free(samples); }
int pocket_speak(const char *text, int voice, short **samples, int *count, int *sample_rate) {
    if (!samples || !count || !sample_rate) return -1;
    *samples=NULL;
    *count=*sample_rate=0;
    if (!text || !*text || voice<0 || voice>1 || strnlen(text,1025)>1024) return -1;
    pthread_mutex_lock(&gate);
    if (!ready) { flite_init(); ready=1; }
    if (!voices[voice]) voices[voice] = voice ? register_cmu_us_rms("") : register_cmu_us_slt("");
    cst_wave *w = voices[voice] ? flite_text_to_wave(text,voices[voice]) : NULL;
    int result=-2;
    if (w && w->samples && w->num_channels==1 && w->sample_rate>=8000 && w->sample_rate<=48000 && w->num_samples>0 && w->num_samples<=60*w->sample_rate) {
        int first=0;
        while (first<w->num_samples && abs((int)w->samples[first])<128) first++;
        if (first<w->num_samples) {
            int start=first>w->sample_rate/40 ? first-w->sample_rate/40 : 0;
            int n=w->num_samples-start;
            short *copy=malloc((size_t)n*sizeof(short));
            if (copy) {
                memcpy(copy,w->samples+start,(size_t)n*sizeof(short));
                *samples=copy;
                *count=n;
                *sample_rate=w->sample_rate;
                result=0;
            }
        }
    }
    if (w) delete_wave(w);
    pthread_mutex_unlock(&gate);
    return result;
}
