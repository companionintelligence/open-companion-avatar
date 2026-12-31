# Starting the Strix Halo voice service

By default the app checks local GPU residency, loads a fresh speech recognizer, initializes the local safety rules and warms Kokoro. Recognition starts in a separate process before importing the session, safety and WebSocket modules. The service starts the first Kokoro phrase as soon as the local model and voice worker are verified. It waits for every dependency before accepting a conversation. This preserves the model check and safety handling on the first turn.

The optional [Hub route](README.md#optional-hub-pool-over-a-private-account-broker) overlaps the broker catalog check with the fixed local Kokoro warmup. Both must succeed before admission, alongside recognition, safety and any requested placement check. The [startup tests](session.check.mjs) hold back each dependency individually and verify refusal on failure. Every reply verifies placement independently. A catalog entry can be present when the model is unloaded. To require a verified inference before accepting a conversation, set `HALO_HUB_WARMUP=june` or `HALO_HUB_WARMUP=sasha` with the private broker. Leave it unset to skip the additional request.

This sends one fixed readiness prompt using the selected system context. It consumes account inference and can take as long as loading the model. The [pool checks](pool.check.mjs) require content and a completed local receipt. The [session checks](session.check.mjs) verify overlap with the voice workers and refusal on failure. Probe text stays out of speech and conversation history. With metrics enabled, record `hubReadyMs` as startup work. A successful probe cannot reserve the worker or guarantee that a subsequent request will route there. Every turn still verifies placement. No local fallback is used.

## Browser startup

By default the service opens the listener after preparation. Set `HALO_PAGE_OVERLAP=1` to let a private launcher fetch assets while the recognizer starts. The launcher must keep the connection alive after opening the page.

1. Wait for a line beginning with `HALO_PAGE ` followed by the expected loopback URL. Verify the host and port against the intended instance. The page can start downloading at this point.
2. The WebSocket upgrade waits for the dependency checks. A failed or cancelled startup rejects it. Never treat the page marker as a ready voice service.
3. The service prints the plain loopback URL after the warm-up succeeds. For browser readiness, also wait for the presenter to reach its Ready phase. Obtain user consent before turning on the microphone.

A supplied `HALO_RENDERER` selects the balanced presenter URL. On-demand launches start the optional renderer after voice initialization. In resident mode the renderer loads alongside speech. With a dedicated socket the service also primes Qwen4 once at startup with the fixed system message, limits it to one output token and discards that output. Visitors never wait for the prime to finish. The Halo UI lets the controls paint before it mounts the 3D room. The first question can use the Gaussian avatar during neural warm-up. Without it the page selects voice-first delivery. The language model can yield the opening phrase once it reaches an unambiguous spoken boundary. This uses the existing speech partition rules. The prompt text, user audio and generated reply stay private.

On the private Halo route, the room bundle begins downloading during the voice handshake. Large static JavaScript assets in the presenter directory use gzip when the client advertises it. The root document and live streams stay separate. See the [host transport tests](../live-presenter/host.test.mjs), [prefix check](qwen.check.mjs) and [presenter session tests](../../apps/web/src/presenter/session.dom.test.ts). Record the neural portrait, the start of listening and the local 3D canvas separately.

## Measuring a run

* Measure from launcher process start to the plain URL, then to browser Ready. Time browser start separately if the browser was closed. For hands-free calls, also capture the transition to Listening.
* Replay a real utterance at 16 kHz. Use a shared audio clock for the last voiced input sample and the first voiced reply sample. Include endpoint detection and network time. A browser audio graph excludes physical speaker and microphone delays.
* With `HALO_METRICS=1`, the startup record includes elapsed milliseconds since Node started. `workersStartMs` precedes ASR creation. `asrReadyMs`, `ttsReadyMs`, `modelCheckMs`, `safetyReadyMs` and optional `hubVerifiedMs` mark readiness of each dependency. `listeningMs` marks the HTTP listener and `serverReadyMs` includes both listener and voice checks. These tasks overlap, so do not add the counters. The separate `hubReadyMs` is the duration of the optional probe itself. See [service markers](serve.mjs) and [timing checks](session.check.mjs).
* The three per-reply counters start when the service receives the complete utterance. Subtract `asrMs` from `firstPhraseMs` for initial language generation and `firstPhraseMs` from `firstAudioMs` for synthesis. The server counter excludes endpoint detection and playback.
* Repeat first turns and follow-ups with and without a competing render. Report all outliers. A fresh application start with model weights already loaded is distinct from loading those weights after a reboot.

Run `pnpm test:halo` and `pnpm exec vitest run scripts/live-stories/turn.test.mjs scripts/live-stories/room.test.mjs` at the repository root.
