# Sasha on AMD Strix Halo

A private, single-user Companion Avatar profile for Linux Ryzen AI Max. The computer runs speech recognition, Qwen4 and speech synthesis. The browser renders Sasha in Bay 07 and animates her from phoneme timings on the playback clock. Running the Gaussian view alone leaves the GPU available for the language model. The optional [ROCm renderer](rocm/README.md) shares the GPU with Qwen4 and streams FlashHead Lite frames to the same browser. No CUDA, hosted inference key or Hub session is needed.

[SparkLive](https://github.com/Enntity/sparklive/tree/75f8d0e3bb5104e380178ce6b2abd376ca667d62) inspired the calling experience and supplied the reference packet layout. The optional [paired adapter](paired/README.md) implements one receive-only output format. The application uses Companion's presenter and conversation protocol, with a separate native implementation of SoulX-FlashHead Lite. SparkLive's studio, photo generation, camera vision, CUDA engine, WebRTC gateway and model packs remain outside this profile.

## Prepare the machine

Use a private Linux account, a recent browser with GPU acceleration, Node 22.18+ with native TypeScript stripping, the repository's pnpm version and the full asset checkout. Use local models and voices you have permission to run. The repository license and third-party asset terms still apply.

1. Run local Ollama with AMD GPU support. Preload the exact tag `qwen4:35b-a3b` at a context of at least 4096 tokens. An existing local variant with a lowercase alphanumeric or hyphen suffix can be selected with `AVATAR_QWEN_MODEL`. The service checks the local model list at startup and around each generation. It refuses to start if reported GPU allocation is below the model size. It never pulls weights, starts another model server or selects another provider.
2. Prepare an offline Python interpreter with NumPy and faster-whisper. Cache the English base model or point `AVATAR_ASR_MODEL_DIR` at its local CTranslate2 directory. Recognition defaults to CPU int8.
3. Prepare an interpreter with NumPy, PyTorch, Kokoro and the English text front end. Cache Kokoro-82M and the voices af_heart, am_michael, bf_emma and bm_george for [the speech worker](../live-stories/speech.py). Sasha uses bf_emma. Leave the room-only and June-only modes unset. Alternatively set `AVATAR_MUSEUM_SPEECH_SOCKET` to an existing owner-only [speech service](../rooms/speechPool.mjs) supporting bf_emma and timed phonemes. This takes precedence over the TTS interpreter.

## Run from the repository root

Replace paths with existing private interpreters. The normal web build runs first so the separate presenter entry can share its assets.

```sh
pnpm install --frozen-lockfile
pnpm build:halo
export AVATAR_ASR_PYTHON=/path/to/asr/bin/python
export AVATAR_ASR_MODEL_DIR=/path/to/faster-whisper-base.en
export AVATAR_TTS_PYTHON=/path/to/kokoro/bin/python
pnpm start:halo
```

Open [Sasha](http://127.0.0.1:54747/?presenter=sasha&latency=voice) when the service prints its URL. Select **Ask a question** and then **Send question**, or **Hands free** to detect end of speech automatically. Use headphones. Select **Mic off** to stop continuous capture. Try asking why the tape archive has teal walls, then request a design brief with the source. The design note is a fictional example. Close the tab to clear session history. Stop the service with Control-C.

See [startup tuning and measurements](STARTUP.md) for optional page preloading and speech timing. The [resident mode guide](rocm/RESIDENT.md) covers the private 512 × 512 worker and recovery tests.

## Holo and Flat

Start from the private Sasha launcher and select **Holo** or **Flat** in the header. The matching query parameters are `mode=holo` and `mode=flat`. Omit the parameter for Studio. The [presentation lifecycle tests](../../apps/web/src/presenter/usePresence.dom.test.ts) cover switching views and leaving the headset. The [session tests](../../apps/web/src/presenter/session.dom.test.ts) cover the audio clock, interruptions and the private routing restrictions.

* **Holo** places a full-height guide on the preview floor in Bay 07. Select a nearby floor spot, adjust Scale or reset placement. The [framing tests](../../apps/web/src/presenter/presenceFraming.node.test.ts) cover framing and size limits.
* **Flat** frames the same guide behind a standing desk. **Compare** puts the optional neural portrait beside the 3D view. The portrait is a frontal video. Only the rig supplies articulated arms and a spatial body. The [director tests](../../apps/web/src/presenter/director.node.test.ts) exercise both gesture sets, word timing, cancellation and reduced motion.
* **Console** and **Reel** direct the guide's attention. On the supporting Strix Halo service, enable **Voice tour** and choose either while Ready for an explanation. The [server tests](session.check.mjs) exercise two fixed exhibit IDs, interruption and conversation history. The service receives the selected ID and looks up a fixed question. The controls do not capture audio or send room geometry.
* **Enter AR** appears with an immersive AR runtime. Use an approved private loopback connection on the viewing device. Keep the server bound to loopback. Select with a controller trigger or pinch. Aim at nearby clear floor to reposition, use Reset to place the guide ahead, or switch between Holo and the floating Flat panel. Talk and Send use the microphone. Stop or squeeze to interrupt. Exit releases the microphone. See the [floor ray tests](../../apps/web/src/presenter/spatialInput.node.test.ts) and [XR session tests](../../apps/web/src/presenter/usePresence.dom.test.ts). This view uses local floor space within a single session. It does not scan obstacles or persist a room map.

For hand input, begin and finish the pinch on the same control. Holo and Flat tolerate a small release drift into empty space. A near miss cannot select Talk or Send. The menu remembers the starting target for each hand independently. Tracking changes on the other hand preserve that target, and visibility or reference-space changes cancel any held pinches. See the [hand selection tests](../../apps/web/src/presenter/menuInput.node.test.ts).

The director chooses a focus from word timings or estimates one from the text. After scheduling each reply phrase, the [speech analysis](../../apps/web/src/presenter/speechStress.ts) checks 280 ms of the synthesized audio around that focus. A voiced syllable can shift a nod or palm lift by up to 120 ms. Quieter passages and closely spaced accents produce smaller gestures. Explicit pointing retains its reach. The analysis uses only the reply audio and makes no network calls.

The [session](../../apps/web/src/presenter/session.ts) ties the gesture to the Web Audio playback clock. Stop cancels queued speech and motion together. The [director tests](../../apps/web/src/presenter/director.node.test.ts) and [playback tests](../../apps/web/src/presenter/session.dom.test.ts) cover timing shifts, reduced motion, interruptions and both scene layouts.

The [director](../../apps/web/src/presenter/director.ts) is a local implementation inspired by the [YiMu project](https://github.com/YiMu-VidGen/YiMu). It uses no YiMu model files.

## Private configuration

* `HALO_OLLAMA_PORT` defaults to 11434 on IPv4 loopback. An absolute owner-only Unix socket in `HALO_OLLAMA_SOCKET` takes precedence and requests persistent residency on that dedicated instance.
* `HALO_PORT` defaults to 54747. Host and Origin checks require the corresponding 127.0.0.1 URL. The service accepts one conversation at a time. It has no user authentication. Keep it private. Do not expose either listener on a public network or share the account.
* For a remote browser, set `HALO_LISTEN_SOCKET` to an unused absolute socket path inside a private directory owned by the service account. Forward the same local port to that socket with SSH, for example `ssh -N -L 127.0.0.1:54747:/absolute/private/ui.sock my-halo`. Setting `HALO_STDIN=1` ties service lifetime to an open input pipe for a supervised launcher.
* `HALO_METRICS=1` prints platform and model details at startup plus stage timings and a local safety flag for each completed reply. Treat these logs as private. The service keeps up to four exchanges in RAM. Interrupted replies contribute only completed phrases. Local safety responses and silence retries stay out of the next prompt. No microphone clips or transcripts are saved by this profile.

## Optional Hub pool over a private account broker

The dedicated Ollama route remains the default. For an account-linked session, replace step 1 with an operator-managed, inference-only Hub broker. Keep the key on the sign-in machine. The browser sends speech to the private recognizer. Only the prompt, text history and transcript go to the broker. Never forward the sign-in listener.

* Set `HALO_HUB_SOCKET` to the absolute path of an owner-only Unix socket and set `HALO_LISTEN_SOCKET` inside an owner-only directory. Leave both `HALO_OLLAMA_PORT` and `HALO_OLLAMA_SOCKET` unset. Forward only to local loopback and close the forwards when finished.
* The [broker client](pool.mjs) uses an HTTP Host of `127.0.0.1:54505` over the Unix socket. The broker must advertise the exact model ID at `GET /v1/models` and support incremental NDJSON at `POST /v1/chat/completions`. A generic OpenAI-compatible server lacks the placement receipts. See the [wire fixtures](pool.check.mjs).
* Require verified Hub response headers before releasing any generated words. The broker normalizes the local worker name to its short hostname. It rejects any other serving node. The app checks this against the presenter host, then matches the request ID, model, backend and completed pool route at stream end. A late error cancels the turn. Earlier audio may already have played. There is no cross-provider retry.
* A catalog response establishes model availability only. For a live check, match each completed request ID in the private metrics to the broker's served-by receipt. Check that both channels report the pool. Revoke the temporary inference grant and close the account session after testing.

Holo and Flat start on the first speech packet while the portrait is hidden. Compare retains the balanced opening when the portrait is visible. Switching views uses the existing audio clock. See the [playback tests](../../apps/web/src/presenter/session.dom.test.ts).

For a custom rig client, see [June and the shared facial controls](../../docs/facial-controls.md). Use the optional [Hub readiness probe](STARTUP.md) when the model may be unloaded. Account for that request in startup timing.

## Verify

```sh
pnpm test:halo
python3 -B scripts/strix-halo/rocm/test_stream.py
pnpm test:presenter
pnpm exec vitest run scripts/rooms/speechPool.test.mjs apps/web/src/presenter --maxWorkers=2
cd scripts/strix-halo/paired
uv run test_paired.py -v
```

The automated checks use fixtures. For a hardware check, verify the expected model and GPU allocation, ask two separate questions, interrupt one answer, then leave a silent turn and ask again. Check the spoken answers, captions and microphone state. Measure end of visitor speech to first audible reply on the client. Server `firstAudioMs` starts after the input arrives and excludes endpoint detection, transport and playback. Report cold startup, first conversation with resident weights and repeat turns separately.
