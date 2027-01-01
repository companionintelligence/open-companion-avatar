#include "pocket_native.h"
#include <llama.h>

#include <algorithm>
#include <cstring>
#include <cstdio>
#include <charconv>
#include <cstdint>
#include <memory>
#include <mutex>
#include <string>
#include <utility>
#include <vector>

namespace {
#ifdef POCKET_GUIDE_PREFIX_HEADER
// Only an optional, build-generated prefix baked into the native library.
// This path never accepts state bytes from an asset, intent, user or network.
#include POCKET_GUIDE_PREFIX_HEADER
#endif
using Turn = std::pair<std::string, std::string>;
struct Session {
    llama_model *model = nullptr;
    llama_context *context = nullptr;
    const llama_vocab *vocab = nullptr;
    // A FILE* passed into llama.cpp stays owned by the caller.
    std::unique_ptr<FILE, decltype(&std::fclose)> container{nullptr, std::fclose};
    std::vector<llama_token> consumed;
    std::vector<Turn> history;
    Turn pending;
    int remaining = 0;
    llama_token previous = LLAMA_TOKEN_NULL;
    ~Session() {
        if (context) llama_free(context);
        if (model) llama_model_free(model);
    }
    void discard() {
        previous = LLAMA_TOKEN_NULL;
        remaining = 0;
        pending = {};
    }
    int complete() {
        if (!pending.second.empty()) {
            if (history.size() == 4) history.erase(history.begin());
            history.push_back(std::move(pending));
        }
        discard();
        return 0;
    }
};

// Encode user text separately so literal model delimiters stay ordinary text.
using Tokens = std::vector<llama_token>;
bool append(Tokens &out, const llama_vocab *vocab, const std::string &text, bool control) {
    if (text.empty()) return true;
    auto start = out.size();
    out.resize(start + text.size() + 16);
    int count = llama_tokenize(vocab, text.data(), static_cast<int>(text.size()), out.data() + start,
                               static_cast<int>(out.size() - start), start == 0, control);
    if (count < 0) return false;
    out.resize(start + count);
    return true;
}
bool format(Session &s, const char *system, const char *question, size_t skip, Tokens &out) {
    out.clear();
    auto message = [&](const char *role, const std::string &content) {
        return append(out, s.vocab, std::string("<|im_start|>") + role + "\n", true) &&
               append(out, s.vocab, content, false) &&
               append(out, s.vocab, "<|im_end|>\n", true);
    };
    if (*system && !message("system", system)) return false;
    if (!question) return true;
    for (size_t i = skip; i < s.history.size(); ++i) {
        const auto &pair = s.history[i];
        if (!message("user", pair.first) || !message("assistant", pair.second)) return false;
    }
    return message("user", question) && append(out, s.vocab, "<|im_start|>assistant\n", true);
}
// The hybrid recurrent model cannot rewind to an arbitrary KV position.
// Reuse only exact extensions of the consumed sequence. On rollover, cancel,
// retokenization or a role change, rebuild from the retained conversation.
bool evaluate(Session &s, Tokens &tokens) {
    const bool extends = !s.consumed.empty() && tokens.size() > s.consumed.size() &&
        std::equal(s.consumed.begin(), s.consumed.end(), tokens.begin());
    size_t start = extends ? s.consumed.size() : 0;
    if (!extends && !s.consumed.empty()) {
        llama_memory_clear(llama_get_memory(s.context), true);
    }
    s.consumed.clear();
    while (start < tokens.size()) {
        int count = static_cast<int>(std::min<size_t>(tokens.size() - start, 256));
        if (llama_decode(s.context, llama_batch_get_one(tokens.data() + start, count))) {
            llama_memory_clear(llama_get_memory(s.context), true);
            return false;
        }
        start += count;
    }
    s.consumed.swap(tokens);
    return true;
}

// Android AssetManager resolves the signed, uncompressed entry in the
// base or split APK. Stream from there instead of writing a second model.
// Ordinary paths keep the existing loader, including paths containing '@'.
llama_model *load_model(Session &s, const char *path, llama_model_params params) {
    std::string name(path);
    auto pos = name.rfind(".apk@");
    if (pos == std::string::npos) return llama_model_load_from_file(path, params);
    int64_t offset = -1;
    const char *end = path + name.size();
    auto result = std::from_chars(path + pos + 5, end, offset);
    if (result.ec != std::errc{} || result.ptr != end || offset <= 0) return nullptr;
    name.resize(pos + 4);
    s.container.reset(std::fopen(name.c_str(), "rb"));
    auto file = s.container.get();
    if (!file || fseeko(file, 0, SEEK_END) || ftello(file) <= offset ||
        fseeko(file, offset, SEEK_SET)) return nullptr;
    // APK entries are typically only four-byte aligned. llama.cpp requires
    // CPU tensor alignment for mmap. Its buffered path also reads the GGUF
    // from the supplied offset and does not fault unrelated APK assets.
    if (offset % 64 != 0) params.load_mode = LLAMA_LOAD_MODE_NONE;
    return llama_model_load_from_file_ptr(file, params);
}
} // namespace

void *pocket_open(const char *path, int threads) try {
    if (!path || !*path) return nullptr;
    static std::once_flag init;
    std::call_once(init, [] { llama_backend_init(); });
    auto s = std::make_unique<Session>();
    auto model = llama_model_default_params();
    model.n_gpu_layers = 0;
#ifdef POCKET_MAPPED_WEIGHTS
    // On aligned Unity builds let the CPU consume the original quantized
    // tensors directly instead of allocating an additional repacked copy.
    model.use_extra_bufts = false;
#endif
    s->model = load_model(*s, path, model);
    if (!s->model) return nullptr;
    s->vocab = llama_model_get_vocab(s->model);
    auto params = llama_context_default_params();
    params.n_ctx = 1024;
    params.n_batch = params.n_ubatch = 256;
    params.n_threads = params.n_threads_batch = std::clamp(threads, 1, 8);
    params.no_perf = true;
    s->context = llama_init_from_model(s->model, params);
    if (!s->context) return nullptr;
    return s.release();
} catch (...) { return nullptr; }

int pocket_prepare(void *ctx, const char *system) try {
    if (!ctx || !system || !*system || std::strlen(system) > 4096) return -1;
    auto &s = *static_cast<Session *>(ctx);
    if (!s.history.empty() || s.remaining || !s.pending.first.empty()) return -1;
    Tokens tokens;
    if (!format(s, system, nullptr, 0, tokens) || tokens.empty() ||
        tokens.size() >= llama_n_ctx(s.context)) return -2;
    if (tokens == s.consumed) return 0;
#ifdef POCKET_GUIDE_PREFIX_HEADER
    // A fresh context, a strict extension and an exact token match are all
    // required. The suffix contains the actual guide and is always decoded.
    // The build tool binds both artifacts to the pinned GGUF and llama.cpp.
    const auto count = sizeof(guide_tokens) / sizeof(guide_tokens[0]);
    if (s.consumed.empty() && count && tokens.size() > count &&
            std::equal(guide_tokens, guide_tokens + count, tokens.begin())) {
        const auto size = sizeof(guide_state) - 1;  // generated string literal
        const auto *state = reinterpret_cast<const uint8_t *>(guide_state);
        auto restored = llama_state_seq_set_data(s.context, state, size, 0);
        if (restored == size) {
            s.consumed.assign(tokens.begin(), tokens.begin() + count);
        } else {
            llama_memory_clear(llama_get_memory(s.context), true);
        }
    }
#endif
    return evaluate(s, tokens) ? 0 : -4;
} catch (...) { return -5; }

int pocket_begin(void *ctx, const char *system, const char *question, int max_tokens) try {
    if (!ctx) return -1;
    auto &s = *static_cast<Session *>(ctx);
    s.discard();
    if (!system || !question || !*question || max_tokens < 1 || max_tokens > 256 ||
        std::strlen(system) > 4096 || std::strlen(question) > 4096) return -1;
    Tokens tokens;
    for (size_t skip = 0;; ++skip) {
        if (!format(s, system, question, skip, tokens)) return -2;
        if (tokens.size() + max_tokens <= llama_n_ctx(s.context)) break;
        if (skip == s.history.size()) return -3;
    }
    if (!evaluate(s, tokens)) return -4;
    s.pending.first = question;
    s.remaining = max_tokens;
    return 0;
} catch (...) { return -5; }

int pocket_next(void *ctx, char *out, int capacity) try {
    if (!ctx || !out || capacity < 1) return -1;
    auto &s = *static_cast<Session *>(ctx);
    while (s.remaining > 0) {
        --s.remaining;
        if (s.previous != LLAMA_TOKEN_NULL) {
            s.consumed.push_back(s.previous);
            if (llama_decode(s.context, llama_batch_get_one(&s.previous, 1))) {
                pocket_reset(ctx);
                return -4;
            }
        }
        const auto *logits = llama_get_logits_ith(s.context, -1);
        if (!logits) { s.discard(); return -4; }
        s.previous = static_cast<llama_token>(std::max_element(logits, logits + llama_vocab_n_tokens(s.vocab)) - logits);
        if (llama_vocab_is_eog(s.vocab, s.previous)) break;
        const int n = llama_token_to_piece(s.vocab, s.previous, out, capacity, 0, false);
        if (n < 0) { s.discard(); return -2; }
        if (!n) continue;
        s.pending.second.append(out, n);
        return n;
    }
    return s.complete();
} catch (...) { return -5; }

void pocket_reset(void *ctx) {
    if (!ctx) return;
    auto &s = *static_cast<Session *>(ctx);
    s.history.clear();
    s.consumed.clear();
    s.discard();
    llama_memory_clear(llama_get_memory(s.context), true);
}

void pocket_close(void *ctx) { delete static_cast<Session *>(ctx); }
