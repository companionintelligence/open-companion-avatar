// Tiny JNI boundary. The Java owner serializes all access on a worker.
#include <jni.h>
#include <stdint.h>
typedef struct VoskModel VoskModel;
typedef struct VoskRecognizer VoskRecognizer;
extern VoskModel *vosk_model_new(const char *);
extern void vosk_model_free(VoskModel *);
extern void vosk_set_log_level(int);
extern VoskRecognizer *vosk_recognizer_new(VoskModel *, float);
extern int vosk_recognizer_accept_waveform(VoskRecognizer *, const char *, int);
extern const char *vosk_recognizer_final_result(VoskRecognizer *);
extern void vosk_recognizer_free(VoskRecognizer *);
#define METHOD(name) Java_computer_ci_avatar_OfflineEar_##name

JNIEXPORT jlong JNICALL METHOD(loadModel)(JNIEnv *env, jclass cls, jstring folder) {
    const char *path = (*env)->GetStringUTFChars(env, folder, NULL);
    if (!path) return 0;
    vosk_set_log_level(-1);
    VoskModel *model = vosk_model_new(path);
    (*env)->ReleaseStringUTFChars(env, folder, path);
    return (intptr_t)model;
}
JNIEXPORT void JNICALL METHOD(dropModel)(JNIEnv *env, jclass cls, jlong model) {
    vosk_model_free((VoskModel *)(intptr_t)model);
}
JNIEXPORT jlong JNICALL METHOD(startDecoder)(JNIEnv *env, jclass cls, jlong model) {
    return (intptr_t)vosk_recognizer_new((VoskModel *)(intptr_t)model, 16000.0f);
}
JNIEXPORT void JNICALL METHOD(dropDecoder)(JNIEnv *env, jclass cls, jlong decoder) {
    vosk_recognizer_free((VoskRecognizer *)(intptr_t)decoder);
}
JNIEXPORT jint JNICALL METHOD(push)(JNIEnv *env, jclass cls, jlong decoder, jbyteArray audio) {
    jsize n = (*env)->GetArrayLength(env, audio);
    jbyte *bytes = (*env)->GetByteArrayElements(env, audio, NULL);
    if (!bytes) return -1;
    int ok = vosk_recognizer_accept_waveform((VoskRecognizer *)(intptr_t)decoder, (const char *)bytes, n);
    (*env)->ReleaseByteArrayElements(env, audio, bytes, JNI_ABORT);
    return ok;
}
JNIEXPORT jstring JNICALL METHOD(result)(JNIEnv *env, jclass cls, jlong decoder) {
    const char *out = vosk_recognizer_final_result((VoskRecognizer *)(intptr_t)decoder);
    return out ? (*env)->NewStringUTF(env, out) : NULL;
}
