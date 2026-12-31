#include <jni.h>
#include "pocket_native.h"
#include "speech/pocket_speech.h"

namespace {
struct Input {
    char data[4097] = {};
    bool valid;
    Input(JNIEnv *env, jbyteArray bytes) {
        auto n = env->GetArrayLength(bytes);
        valid = n <= 4096;
        if (valid && n) env->GetByteArrayRegion(bytes, 0, n, reinterpret_cast<jbyte *>(data));
    }
};
}
#define API(name) Java_com_companionintelligence_avatar_PocketNative_##name
extern "C" {
JNIEXPORT jlong JNICALL API(open)(JNIEnv *e, jclass, jbyteArray path) {
    Input p(e, path);
    return p.valid ? reinterpret_cast<jlong>(pocket_open(p.data, 3)) : 0;
}
JNIEXPORT jbyteArray JNICALL API(speech)(JNIEnv *e, jclass, jbyteArray text, jint voice) {
    Input line(e, text);
    short *samples = nullptr;
    int count = 0, rate = 0;
    if (!line.valid || pocket_speak(line.data, voice == 1 ? 1 : 0, &samples, &count, &rate) != 0) return nullptr;
    jbyteArray bytes = nullptr;
    if (rate == 16000 && count > 0 && count <= rate * 60) {
        bytes = e->NewByteArray(count * 2);
        if (bytes) e->SetByteArrayRegion(bytes, 0, count * 2, reinterpret_cast<jbyte *>(samples));
    }
    pocket_speech_free(samples);
    return bytes;
}
JNIEXPORT jint JNICALL API(begin)(JNIEnv *e, jclass, jlong h, jbyteArray system, jbyteArray question) {
    Input s(e, system), q(e, question);
    return s.valid && q.valid ? pocket_begin(reinterpret_cast<void *>(h), s.data, q.data, 64) : -1;
}
JNIEXPORT jint JNICALL API(next)(JNIEnv *e, jclass, jlong h, jbyteArray result) {
    if (e->GetArrayLength(result) < 16384) return -1;
    char data[16384];
    int size = 0;
    for (int i = 0; i < 4; ++i) {
        int n = pocket_next(reinterpret_cast<void *>(h), data + size, 4096);
        if (n < 0) return -1;
        if (!n) break;
        size += n;
    }
    if (size) e->SetByteArrayRegion(result, 0, size, reinterpret_cast<jbyte *>(data));
    return size;
}
JNIEXPORT void JNICALL API(reset)(JNIEnv *, jclass, jlong h) { pocket_reset(reinterpret_cast<void *>(h)); }
JNIEXPORT void JNICALL API(close)(JNIEnv *, jclass, jlong h) { pocket_close(reinterpret_cast<void *>(h)); }
}
