# Selective voice conversations

Use the selective worker with a compatible private Hub. Keep the credential on the proxy. The configured OpenAI-compatible model and the requested model must both be `ci-avatar-selective-35b-a3b` for voice control. Configure an HTTPS endpoint ending in `/api/inference/pool/v1`. The loopback test harness can also use HTTP. Other models keep their normal generation options. See [speech broker tests](test/speech.test.ts).

## Reply length

The broker uses a 128-token reply budget. Set `APP_SELECTIVE_MAX_TOKENS` to `192` or `256` on the proxy only when the selected worker supports that reply length. A speech reservation and its commit use the same limit. By default follow-ups carry prior messages without a voice ticket. A length stop is an incomplete answer. The proxy does not retry after streaming partial output. See [speech broker tests](test/speech.test.ts).

## Optional follow-up prefill

For a worker that checks the exact conversational prefix, set `APP_SELECTIVE_HISTORY=1` on the private proxy and `llm.speech_history=true` in the web configuration. The container, static config generator and Hub demo set the client flag from the environment for the selective model. Set the flag on both web and proxy services. Enable this only for trusted conversations. Detecting speech, even a false start, can then resend the system instructions and up to eight completed exchanges to the configured server before transcription. The new question waits for confirmation. No audio, local message metadata or Memory requests are part of prefill.

Each utterance gets a new session and a one-use ticket. If the transcript needs more space, or an exchange or instruction changes, the client cancels the stale reservation and sends the ordinary bounded chat request. Rejected starts do not require a ticket. Failed commits are never automatically replayed. Leave the flags off for workers that only accept the first turn.

## What gets sent

The selective client keeps the instructions and current question. It sends up to eight recent complete exchanges in order. A question interrupted before the first answer stays in the local chat and is left out of subsequent requests. The browser checks byte limits and estimates space for optional history. The worker tokenizes the actual wire input. See [client history tests](../../packages/core/src/services/llm/models/selectiveHistory.node.test.ts).

When a user explicitly enables Memory and grants access, the proxy combines recalled context and the original instructions into the worker’s single system message. This changes the prompt and makes it ineligible for exact fixed-profile reuse. See [Memory adapter tests](test/upstream.ciServer.test.ts) and [the speech control restrictions](test/speech.test.ts).

## Keep the Hub connection ready between replies

Set `APP_PRECONNECT_HUB_POOL=true` on the proxy to let it contact the configured Hub during speech recognition and briefly after successful chat. Leave it unset to disable both. This works with HTTPS pool endpoints ending in `/api/inference/pool` for Ollama or `/api/inference/pool/v1` for OpenAI-compatible chat. The latter also requires a configured key for generation. See [preconnection tests](test/pool-preconnect.test.ts).

This option sends a credential-free GET to the Hub’s public `/api/inference/pool/identify` endpoint. The Hub can observe the proxy’s network address and timing. The probe has no message, user identifier, model, cookies or authorization headers. The runtime may reuse the connection for another turn. The probe leaves model loading and pool routing to the usual generation request.

After delivering a complete reply with text, the proxy can send up to eight checks, spaced three seconds apart, starting none after 27 seconds. The schedule is shared across conversations in that process. A new streaming turn or recognition upload replaces pending work. An error, an unrecognized Hub marker or a disabled option stops further checks. The proxy never repeats a chat request to test the connection. See [follow-up tests](test/pool-followup.test.ts).

## Chat endpoint configuration

Configure the final chat endpoint on the proxy. For OpenAI-compatible providers and AIAvatarKit, set the base URL before `/chat/completions`. For Ollama, set the base URL before `/api/chat`. Chat POSTs reject HTTP redirects to prevent forwarding the conversation. If an installation used an address that redirects from HTTP to HTTPS, configure the final HTTPS address directly. [Chat redirect tests](test/chat-redirect.test.ts)
