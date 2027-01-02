# Private phone calls

Open **/call** on the private host. Choose Jane, Jack, John, Sasha or Mara. Tap **Hands free** to let your host start recognizing speech and preparing a reply during pauses. It waits for you to finish before playing the reply. Speak over a reply to interrupt. **Ask once** records just one turn and waits for **Send**. Typing works without microphone permission. Use **End call** before putting the phone away. Hiding the page also disconnects it. See the [mobile acceptance test](../check-host-call.mjs) and [session tests](../../apps/web/src/presenter/session.dom.test.ts).

## Install on the host

Use the repository Node version, pnpm, a local Ollama installation, Caddy and Tailscale. Install a local GGUF chat model first. The example uses `gemma4:e4b`. Provision the [pinned Pocket assets](../../docs/NEURAL-WINDOW.md#install-and-verify) once. The [host renderer](call-renderer.mjs) needs working WebGL 2 for the four Gaussian portraits and WebGPU with shader-f16 for Mara. Linux uses Vulkan.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
node scripts/pocket-avatar.mjs --vision
node scripts/pocket-avatar.mjs --vision --check
pnpm --filter @ci-avatar/web build
pnpm --filter @ci-avatar/web exec vite build --config vite.presenter.config.ts
ollama show gemma4:e4b
```

For the optional Kokoro voices, set the [host voice variables](#timed-kokoro-voices) in the Node terminal first. Run the following from the repository root in separate terminals. Substitute your machine’s HTTPS DNS name from Tailscale. Use a free HTTPS port. Keep the origin exact, including the port and **no trailing slash**.

```sh
caddy run --config scripts/live-presenter/call.Caddyfile --adapter caddyfile
```

```sh
CALL_ORIGIN=https://your-host.your-tailnet.ts.net:15847 CALL_MODEL=gemma4:e4b node scripts/live-presenter/call-host.mjs
```

```sh
tailscale serve --bg --https=15847 http://127.0.0.1:15857
```

Limit tailnet access to the intended callers before enabling the service. Use Serve with Funnel disabled. Anyone allowed to reach the port can start their own session. There is no additional application login. The [gateway tests](call-host.test.mjs) cover exact Origin and Host checks, socket limits and path restrictions. With another reverse proxy, preserve the original Host and Origin and forward WebSocket upgrades. Keep both listeners on loopback. Do not expose Ollama or any debugging ports.

For a loopback-only test, omit `CALL_ORIGIN` and the Serve command, then open `http://127.0.0.1:15857/call` on the machine. Rebuild the optional presenter entry after each normal SPA build and restart the gateway when changing builds. To stop sharing, run `tailscale serve --https=15847 off` and stop both local processes.

## Optional native speech recognition

The [native worker](call-asr.rs) runs [TinyASR](https://github.com/dkaraush/tinyasr/tree/388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454) on the host CPU. It reads the same English model and Silero VAD as the host browser. Install the Pocket assets and build the presenter first. Use Rust with edition 2024 support, Node 26 and ffmpeg. Run these commands at the repository root on the inference machine. Keep the executable outside the served directory.

```sh
asr_dir="$(mktemp -d)"
git -C "$asr_dir" init
git -C "$asr_dir" remote add origin https://github.com/dkaraush/tinyasr.git
git -C "$asr_dir" sparse-checkout set --cone src include
git -C "$asr_dir" fetch --filter=blob:none --depth=1 origin 388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454
git -C "$asr_dir" checkout --detach FETCH_HEAD
RUSTFLAGS="-C target-cpu=native" cargo build --release --offline --lib \
  --manifest-path "$asr_dir/Cargo.toml" --target-dir "$asr_dir/target"
mkdir -p "$HOME/.local/bin"
export CALL_TINYASR="$HOME/.local/bin/companion-call-asr"
rustc -O -C panic=abort -C target-cpu=native --edition=2024 \
  --extern tinyasr="$asr_dir/target/release/libtinyasr.rlib" \
  scripts/live-presenter/call-asr.rs -o "$CALL_TINYASR"
node scripts/check-call-asr.mjs
```

Start the gateway with `CALL_TINYASR` set. The [loader](call-asr.mjs) checks both compressed files relative to the presenter HTML against pinned digests. Bad assets or a missing configured executable fail startup. A [runtime failure](call-asr.test.mjs) falls back to the host browser for that recording. The [recording check](../check-call-asr.mjs) tests eight local clips, silence, cancellation and reuse. Unset `CALL_TINYASR` and restart to use the browser alone. Keep the [TinyASR and Silero notices](../../apps/web/public/credits/pocket-notices.txt) with the local assets.

## Timed Kokoro voices

For [five host voices](call-voice.test.mjs), use Node 26 and the Python 3.12 environment, dictionary and three files in [the pinned timestamped export guide](../rooms/SPEECH-POOL.md#optional-timed-onnx-worker-for-june). Use only its dependency and download instructions. Keep the files outside the web root. From the same revision, add the following four styles and check their SHA-256 digests. The [model tests](../live-stories/test_timed_kokoro.py) cover a shared session, English pronunciation for both accents and missing dependencies.

| File | SHA-256 |
| --- | --- |
| voices/af_heart.bin | `d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b` |
| voices/am_michael.bin | `1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1` |
| voices/bm_george.bin | `c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc` |
| voices/af_bella.bin | `f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b` |

Set the following before starting the gateway.

```sh
export CALL_KOKORO=/absolute/path/to/kokoro
export AVATAR_CALL_PYTHON=/absolute/path/to/venv/bin/python
export AVATAR_TTS_THREADS=6 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
```

The [gateway](call-voice.mjs) warms the selected local worker before listening. A failed warm-up stops startup. To use the original host-browser voices, unset `CALL_KOKORO` and restart the gateway. An interruption releases the caller while the [worker finishes and discards its cancelled job](../live-stories/voiceFailover.test.mjs).

The [voice tests](../live-stories/test_timed_kokoro.py) cover how the host reads calendar dates, times, price ranges, temperatures, abbreviations and links and adjusts pacing and pauses for questions and clauses.

The [Gaussian faces](../../apps/web/src/presenter/measureLips.node.test.ts) use timed speech sounds and measured audio energy. With Phonon, they estimate English mouth shapes against the waveform. [Mara](../../apps/web/src/presenter/hostMara.node.test.ts) plans motion directly from the audio and needs extra time on the first phrase. In a continuous reply, the next packet can travel up to 200 ms early. [Picture timing tests](../../apps/web/src/presenter/session.dom.test.ts) cover device output delay, dropped frames and interruption. Headset delay depends on what the browser reports.

### Optional GPU speech and dedicated local chat

Keep the tokenizer, style packs and dictionary from [timed Kokoro](#timed-kokoro-voices). For GPU speech use a separate Python 3.12 environment for `AVATAR_CALL_PYTHON`. The [ROCm adapter](../live-stories/call_kokoro_rocm.py) was tested with ROCm PyTorch 2.8, `kokoro==0.9.4` and `loguru==0.7.3`. Provision these two local files outside the web root from [hexgrad/Kokoro-82M at the pinned revision](https://huggingface.co/hexgrad/Kokoro-82M/tree/f3ff3571791e39611d31c381e3a41a3af07b4987).

- `config.json`
- `kokoro-v1_0.pth`

Set `CALL_KOKORO_ROCM` to their absolute parent directory. The [adapter tests](../live-stories/test_timed_kokoro.py) cover rejection of a mismatched snapshot and reuse of the same style, tokens and sample clock. The worker checks both file digests before importing the model and disables Hub downloads. To select a card, point `AVATAR_CALL_PYTHON` at an executable wrapper like this one. Keep device filtering inside the voice worker so both FlashHead workers can still see their respective cards.

```sh
#!/bin/sh
export ROCR_VISIBLE_DEVICES=1 MIOPEN_FIND_MODE=2
export HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1
exec /absolute/path/to/voice-rocm/bin/python "$@"
```

Retain the original CPU environment for `AVATAR_MOTION_PYTHON`. To revert, unset `CALL_KOKORO_ROCM`, restore the CPU voice executable and restart. Run the [normalization and five-voice checks](../live-stories/test_kokoro_rocm.py) with the configured environment using `(cd scripts/live-stories && "$AVATAR_CALL_PYTHON" -B -m unittest test_kokoro_rocm)`. Use [the real call benchmark](../measure-host-call.mjs) to measure the full path after startup.

If a shared Ollama server evicts the call model or loads a large context, a second local instance can use the installed call model and a smaller context. For example, use a dedicated service with `OLLAMA_HOST=127.0.0.1:25859`, `OLLAMA_NO_CLOUD=1`, `OLLAMA_CONTEXT_LENGTH=8192` and a local copy of the model. Set `CALL_OLLAMA_PORT=25859` on the gateway. Allow headroom for both model instances. The [session tests](call-session.test.mjs) cover the fixed loopback address, refusal of remote models and the one-token idle warm-up. With no override the gateway uses port 11434.

### Optional native motion for Mara

Use the same local Python installation with NumPy and ONNX Runtime. The [planner tests](../live-stories/test_call_motion.py) cover input validation, pinned assets and isolation between animation jobs. Use the Pocket files already installed by the build. Set these in the gateway shell before launching it.

```sh
export AVATAR_MOTION_PYTHON="$AVATAR_CALL_PYTHON"
export CALL_MARA_MODELS="$PWD/apps/web/dist/pocket/files/photo/m"
(cd scripts/live-stories && "$AVATAR_MOTION_PYTHON" -B -m unittest test_call_motion test_timed_kokoro)
```

The [host adapter](../../apps/web/src/presenter/maraMotion.node.test.ts) uses the 1.5.1 quick planner. It times a local probe before switching and keeps the host browser worker available if the native worker returns an invalid window. Native startup requires all three pinned files. To revert to browser motion, unset `CALL_MARA_MODELS` and restart. Retain the [Pocket Avatar and Callable credits](../../apps/web/public/credits/pocket-notices.txt).

With native motion enabled, the [gateway](call-host.test.mjs) can hold a fresh Mara renderer in memory using [Pocket’s sleep control](../../apps/web/src/presenter/hostMara.node.test.ts). On Linux, `CALL_MARA_DRI_PRIME` sets the Mesa device preference only for Pocket browsers. Set `CALL_MARA_STANDBY=0` and restart to turn off Mara preloading.

[Mara’s motion tests](../../apps/web/src/presenter/maraMotion.node.test.ts) cover the native opening window, brief closures on P, B and M, rounded vowels and a return to rest during measured silence. They use the timing of the same speech sent to the phone. A [warm native opening](../../apps/web/src/presenter/hostMara.node.test.ts) can send audio 18 ms ahead of the first picture timestamp. A slow or busy planner retains the longer lead. The [phone](../../apps/web/src/presenter/session.dom.test.ts) can request [binary portraits](call-session.test.mjs) with a short JSON header and the original JPEG bytes. Older clients keep their JSON packets.

### What happens during a pause

With **Hands free** and Kokoro, the [speech gate](../../apps/web/src/presenter/voiceGate.node.test.ts) can send the current utterance after 80 ms of quiet. If speech resumes, the next two attempts wait 96 and 128 ms to avoid mistaking short gaps before consonants for the end of the question. The default is 440 ms of quiet. On a phone call with a matching local draft containing at least 750 ms from speech onset to the last active block, the [host](call-session.test.mjs) can flag likely sentence endings. The gate then waits for 368 ms of continuous quiet, or 320 ms for a direct question of at least four words. After a long pause and a fresh stretch of speech, a retry can start at 80 ms. This is a heuristic. A long pause inside a sentence can still end a turn. The [host](call-session.test.mjs) may pass a provisional transcript to local Ollama and synthesize the opening phrase. [FlashHead](call-profiles.test.mjs) can render that clip privately. It attaches a turn ID only when the exact clip is confirmed. The [phone](../../apps/web/src/presenter/session.dom.test.ts) revokes that work if speech resumes. Only a sample-for-sample match can release a draft. Unconfirmed drafts expire after 2.5 seconds. A discarded draft cannot reach the screen, speakers or conversation history. Keep model request logging off on the host.

The [gateway](call-session.test.mjs) limits previews to three within the first ten seconds. A client without draft support can still request recognition alone. If a preview cannot be sent or no longer matches, the phone sends the full recording when you finish. Use **Ask once** to keep speech on the phone until you tap **Send**.

## Verify the conversation

To check hands-free timing directly on your phone, open `/call?presenter=mara&renderer=flash&timing=1`. The [phone timing test](../../apps/web/src/presenter/session.dom.test.ts) covers the **Reply** badge. It estimates the interval from the last detected voiced microphone block through the actual pause and host round trip to the first scheduled reply sample above 160/32768. It excludes the speaker and uses a different input threshold from the benchmark below. The estimate stays in the tab. Omit `timing=1` to hide it.

```sh
pnpm test:presenter
pnpm exec vitest run apps/web/src/presenter apps/web/src/neural
node scripts/check-host-call.mjs https://your-host.your-tailnet.ts.net:15847
node scripts/measure-host-call.mjs https://your-host.your-tailnet.ts.net:15847 5
```

The [acceptance script](../check-host-call.mjs) needs ffmpeg. It uses bundled speech on a simulated phone, blocks model files and outside requests, checks moving pictures and non-silent speech, follows up, interrupts, reconnects and checks microphone release. It checks that talking pictures use increasing sample offsets within the queued audio. The first packet delay starts at the final submission or pause confirmation. It excludes recognition already completed during the pause. The onset estimate adds the time until the first absolute signed PCM value above 160. A negative packet gap means audio arrived early. These measurements exclude silence detection, audio scheduling, speaker latency and any extra network time on a physical phone.

The [Mara benchmark](../measure-host-call.mjs) opens fresh mobile Chromium sessions and injects a bundled question using Web Audio. Allow eight seconds between sessions for standby. `ready` measures navigation to the ready UI. `total` measures from the last input sample above 0.01 to the first scheduled 24 kHz response sample above 160/32768, including pause detection. `confirm` and `afterConfirm` give the two portions of that interval when the phone confirms a draft. All times are milliseconds. A run on the host through the private HTTPS address excludes the physical handset, its speakers and the cellular leg.

## One picker for calls

Use **All** on the phone to change a face, voice, speaking style or name. The [picker tests](../../apps/web/src/presenter/PhoneCall.dom.test.tsx) cover photo permission, availability, optional saving and hiding the guest image on hangup. Reconnect keeps the selected profile in memory. **Start call** opens a fresh conversation. Saved profiles, including the portrait and notes, use this browser’s local storage. Anyone with access to that browser profile can read them. Delete a saved profile in the picker to remove it. Notes are explicit preferences, separate from the four recent exchanges in the current connection. See the [profile and session tests](call-session.test.mjs).

Set the options you want on the host before starting the gateway. Leave them unset to keep the smaller installation.

```sh
export CALL_CAST_STANDBY=1 CALL_PHOTOS=1 CALL_BODIES=1
# Optional for Mara with native Kokoro and the local AMD launcher
export CALL_FLASHHEAD=/absolute/path/to/launch CALL_FLASH_GPUS=0,1
```

- [Standby](call-host.test.mjs) preloads a separate renderer for each preset, refills while connected and refreshes the [local chat model](call-session.test.mjs) while idle. Set `CALL_CAST_STANDBY_DEPTH=2` for a second visit to each preset. With every option above enabled, budget for ten idle portrait browsers, four body browsers, one guest browser, two [single-use face detectors](call-rig.mjs) and up to two callers. Each claimed browser is private to one caller. Allow up to six additional sleeping browsers and six fitted photos (up to 8 MiB each before encoding). The [return tests](call-return.test.mjs) cover eviction after 60 seconds, private page and image matching and switching during a fit. The [session tests](call-session.test.mjs) cover hangup cleanup and prevent parking a renderer after a speech preview. Used renderers close, so a switch after talking can still depend on spare availability.
- The [guest spare](../../apps/web/src/presenter/hostMara.node.test.ts) starts with public assets only. With native recognition and Kokoro, the [guest voice tests](call-guest.test.mjs) cover talking while a new photo fits. When standby is enabled, the host fits a [temporary face mesh](../../apps/web/src/presenter/guestMesh.node.test.ts) in parallel with Pocket. The [guest renderer](call-rig.test.mjs) uses the original photo, speech sounds and audio level while the neural portrait loads. Pocket takes over when queued speech finishes. If detection or graphics setup fails, the phone can keep showing the still until Pocket is ready. Set `CALL_GUEST_RIG=0` to disable the temporary mesh. Reloading the tab or ending the call starts a new private visit.
- In hands-free mode [Mara’s opening motion](call-opening.test.mjs) can start on the host while a pause is still provisional. Only confirmation of the same clip releases its audio and pictures. The [voice gate tests](../../apps/web/src/presenter/voiceGate.node.test.ts) cover pause retries and the final silence interval.
- [Photo calls](../check-call-cast.mjs) include the 18 fictional adult portraits in [cast](../../apps/web/src/presenter/cast), generated offline with RealVisXL V5.0 Lightning (revision `f4454158cedaab9f0688c199561d6c92525f3a85`). The installer needs no image generator. Use a centered portrait you have permission to animate. The phone crops and re-encodes it, then sends the square JPEG and selected settings to this host for the call. The [host](call-profiles.test.mjs) accepts no image URLs. These portraits use Pocket. The four [animated body rigs](../../packages/core/src/components/neural/callMotion.node.test.ts) work with Jane, Jack, John and Sasha. [Expression tests](../../apps/web/src/presenter/phraseExpression.node.test.ts) cover speech emphasis and reduced motion.
- Install [native voices](#timed-kokoro-voices) to use all five voice choices. See [optional consented voices](CLONES.md) for private references. Cloning can add seconds. The gateway does not synthesize provisional speech in a cloned voice.
- For FlashHead, use the [AMD launcher](../../docs/NEURAL-PLUGINS.md#flashhead-on-amd) with its models installed locally. Use `CALL_FLASH_GPUS=0` for a single card. The [pool tests](call-profiles.test.mjs) cover individual GPU reservations and stale pictures. Each worker holds Mara on its own GPU. Calls use four denoising steps at 384 pixels. The [throughput benchmark](../neural-host/check-rocm.mjs) uses the launcher's default step count. Open `/call?presenter=mara&renderer=flash` once ready or choose FlashHead in **All**. The [gateway](call-host.mjs) keeps Pocket on the same speech clock for listening, startup and late frames. The FlashHead badge indicates the worker assigned at connection.

Run these [gallery](../check-call-cast.mjs) and [timing](../measure-host-call.mjs) checks against a configured private host. The timing check uses five different recordings in one hands-free call. It requires FlashHead pictures on every turn and reports the median, nearest-rank p95, maximum and counts below 500, 600 and 800 ms. Add `--cast` to repeat the same questions with every preset. Use `--delay-ms=30` to add 30 ms to each direction of the WebSocket in the test browser. This models a longer round trip without simulating jitter, loss, mobile radios or hardware audio latency. The [frame report](../measure-host-call.test.mjs) compares FlashHead timestamps with each phrase’s 960-sample grid. Add `--paint` in Chromium to compare each timestamped canvas draw against its phrase on the Web Audio output clock. The report includes the draw count and absolute timing errors. It excludes screen scanout and the acoustic path to the listener. The [switch check](../check-call-switch.mjs) separately measures poster, ready and live times for the presets and a bundled portrait. Run the gallery check with `--rig photo` to verify early speech animation and the handoff to Pocket. Add `--during-fit` to the switch check to leave and return to a guest while the photo is processing. Its optional budget applies to preset switches, returns and the final selection in a burst.

```sh
node scripts/check-call-cast.mjs https://your-host.your-tailnet.ts.net:15847
node scripts/check-call-switch.mjs https://your-host.your-tailnet.ts.net:15847 300
node scripts/measure-host-call.mjs https://your-host.your-tailnet.ts.net:15847 1 --flash --conversation
```

## Data flow and limits

- The [phone](../../apps/web/src/presenter/PhoneCall.tsx) captures English speech in short turns, plays 24 kHz audio and draws a live JPEG stream. Hands-free mode keeps the microphone open while connected. The [voice gate](../../apps/web/src/presenter/voiceGate.ts) bounds each utterance to 19 seconds. Use headphones if the speaker triggers interruptions.
- An [isolated host page](../../apps/web/src/presenter/HostRenderer.tsx) keeps a TinyASR fallback and runs the selected Gaussian portrait or [Pocket Avatar](../../apps/web/src/presenter/hostMara.ts) for Mara. Speech comes from the optional local worker or from Phonon or Nano in this host page. The [gateway](call-host.mjs) allows two simultaneous calls. The [call service](call-session.mjs) checks the model locally before sending the question to loopback Ollama. It keeps up to four exchanges in memory, closes inactive sessions after three minutes and releases the renderer on disconnect. See [interruption and isolation tests](call-session.test.mjs). Do not enable upstream prompt logging if conversations are sensitive.
- The HTTPS connection carries speech, captions and images. A slow link can drop pictures. The normal [neural window](../../docs/NEURAL-WINDOW.md) remains the on-device experience. This private service is separate from the public static build.
