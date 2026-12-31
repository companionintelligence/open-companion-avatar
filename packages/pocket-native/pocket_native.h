#pragma once
#ifdef _WIN32
#define POCKET_API __declspec(dllexport)
#else
#define POCKET_API __attribute__((visibility("default")))
#endif
#ifdef __cplusplus
extern "C" {
#endif
// Serialize on one background worker per context. No call retains input pointers.
// Android may pass a signed uncompressed asset as /path/base.apk@<decimal byte offset>.
POCKET_API void *pocket_open(const char *model_path, int threads);
// Optional exact system prompt prefill before the first question. Does not add a turn.
POCKET_API int pocket_prepare(void *ctx, const char *system_prompt);
// Starts a new turn. A new begin discards any unfinished turn. Negative on error.
POCKET_API int pocket_begin(void *ctx, const char *system_prompt, const char *question, int max_tokens);
// One raw UTF-8 fragment, no NUL. Accumulate before decoding. 0 ends a turn.
// Allocate at least 4096 bytes. On negative return discard the unfinished turn.
POCKET_API int pocket_next(void *ctx, char *utf8, int capacity);
POCKET_API void pocket_reset(void *ctx);
POCKET_API void pocket_close(void *ctx);
#ifdef __cplusplus
}
#endif
