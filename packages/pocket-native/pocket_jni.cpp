#include <jni.h>
#include <asm/hwcap.h>
#include <dlfcn.h>
#include <sys/auxv.h>
#include "pocket_native.h"
#include "speech/pocket_speech.h"

namespace {
// Keep one dispatch table for the process. Never pass an opaque session
// created by one backend into another, including on initialization errors.
struct Backend {
    decltype(&pocket_open) open;
    decltype(&pocket_prepare) prepare;
    decltype(&pocket_begin) begin;
    decltype(&pocket_next) next;
    decltype(&pocket_reset) reset;
    decltype(&pocket_close) close;
};

const Backend &engine() {
    static const Backend selected = [] {
        const Backend portable{pocket_open, pocket_prepare, pocket_begin, pocket_next, pocket_reset, pocket_close};
        if (!(getauxval(AT_HWCAP) & HWCAP_ASIMDDP)) return portable;
        void *lib = dlopen("libpocket_dotprod.so", RTLD_NOW | RTLD_LOCAL);
        if (!lib) return portable;
        Backend fast{
            reinterpret_cast<decltype(&pocket_open)>(dlsym(lib, "pocket_open")),
            reinterpret_cast<decltype(&pocket_prepare)>(dlsym(lib, "pocket_prepare")),
            reinterpret_cast<decltype(&pocket_begin)>(dlsym(lib, "pocket_begin")),
            reinterpret_cast<decltype(&pocket_next)>(dlsym(lib, "pocket_next")),
            reinterpret_cast<decltype(&pocket_reset)>(dlsym(lib, "pocket_reset")),
            reinterpret_cast<decltype(&pocket_close)>(dlsym(lib, "pocket_close"))
        };
        if (fast.open && fast.prepare && fast.begin && fast.next && fast.reset && fast.close)
            return fast;
        dlclose(lib);
        return portable;
    }();
    return selected;
}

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
JNIEXPORT jlong JNICALL API(open)(JNIEnv *e, jclass, jbyteArray path, jint threads) {
    Input p(e, path);
    return p.valid ? reinterpret_cast<jlong>(engine().open(p.data, threads)) : 0;
}
JNIEXPORT jint JNICALL API(prepare)(JNIEnv *e, jclass, jlong h, jbyteArray role) {
    Input prefix(e, role);
    return prefix.valid ? engine().prepare(reinterpret_cast<void *>(h), prefix.data) : -1;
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
    return s.valid && q.valid ? engine().begin(reinterpret_cast<void *>(h), s.data, q.data, 64) : -1;
}
// Preserve the original byte-count ABI for older shells. A new caller also
// learns whether generation ended inside this group. Never probe an extra
// token for that purpose, as it would change cancellation and turn history.
static jint chunk(JNIEnv *e, jlong h, jbyteArray result, bool report_end) {
    if (e->GetArrayLength(result) < 16384) return -1;
    char data[16384];
    int size = 0;
    bool done = false;
    for (int i = 0; i < 4; ++i) {
        int n = engine().next(reinterpret_cast<void *>(h), data + size, 4096);
        if (n < 0 || n > 4096) return -1;
        if (!n) { done = true; break; }
        size += n;
    }
    if (size) e->SetByteArrayRegion(result, 0, size, reinterpret_cast<jbyte *>(data));
    return size | (report_end && done ? 0x10000 : 0);
}
JNIEXPORT jint JNICALL API(next)(JNIEnv *e, jclass, jlong h, jbyteArray result) {
    return chunk(e, h, result, false);
}
JNIEXPORT jint JNICALL API(nextChunk)(JNIEnv *e, jclass, jlong h, jbyteArray result) {
    return chunk(e, h, result, true);
}
JNIEXPORT void JNICALL API(reset)(JNIEnv *, jclass, jlong h) { engine().reset(reinterpret_cast<void *>(h)); }
JNIEXPORT void JNICALL API(close)(JNIEnv *, jclass, jlong h) { engine().close(reinterpret_cast<void *>(h)); }
}
