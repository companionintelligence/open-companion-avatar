#include "pocket_native.h"
#include <llama.h>

#include <algorithm>
#include <cstring>
#include <memory>
#include <mutex>
#include <string>
#include <utility>
#include <vector>

namespace {
using Turn = std::pair<std::string, std::string>;
struct Session {
    llama_model *model = nullptr;
    llama_context *context = nullptr;
    const llama_vocab *vocab = nullptr;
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
    for (size_t i = skip; i < s.history.size(); ++i) {
        const auto &pair = s.history[i];
        if (!message("user", pair.first) || !message("assistant", pair.second)) return false;
    }
    return message("user", question) && append(out, s.vocab, "<|im_start|>assistant\n", true);
}
} // namespace

void *pocket_open(const char *path, int threads) try {
    if (!path || !*path) return nullptr;
    static std::once_flag init;
    std::call_once(init, [] { llama_backend_init(); });
    auto s = std::make_unique<Session>();
    auto model = llama_model_default_params();
    model.n_gpu_layers = 0;
    s->model = llama_model_load_from_file(path, model);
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
    llama_memory_clear(llama_get_memory(s.context), true);
    for (size_t start = 0; start < tokens.size();) {
        int count = static_cast<int>(std::min<size_t>(tokens.size() - start, 256));
        if (llama_decode(s.context, llama_batch_get_one(tokens.data() + start, count))) return -4;
        start += count;
    }
    s.pending.first = question;
    s.remaining = max_tokens;
    return 0;
} catch (...) { return -5; }

int pocket_next(void *ctx, char *out, int capacity) try {
    if (!ctx || !out || capacity < 1) return -1;
    auto &s = *static_cast<Session *>(ctx);
    while (s.remaining > 0) {
        --s.remaining;
        if (s.previous != LLAMA_TOKEN_NULL && llama_decode(s.context, llama_batch_get_one(&s.previous, 1))) {
            s.discard();
            return -4;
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
    s.discard();
    llama_memory_clear(llama_get_memory(s.context), true);
}

void pocket_close(void *ctx) { delete static_cast<Session *>(ctx); }
