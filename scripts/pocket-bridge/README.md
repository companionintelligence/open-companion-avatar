# Pocket portraits in Unity and Unreal

The optional bridge renders [Steve Darlow’s Pocket Avatar](https://github.com/kerpopule/pocket-avatar) in a private Chromium WebGPU process. The engine displays the animated portrait as a texture. Use it for a museum screen or a speaking portrait. Keep the existing full-body character for walking, IK and room interactions. Keep the [model credits](../../apps/web/public/pocket-sdk/CREDIT.md) visible, including in recordings.

## Start a local session

Use Node 26 with the repository dependencies installed and Chromium from the project's Playwright version. The machine running the bridge needs WebGPU with shader-f16. Use a **trusted private workstation**. The HTTP listener binds to 127.0.0.1 and rejects browser-origin requests. It has no per-user authentication. Other native processes on this machine can access the bridge or drive the shared session. Never expose it to a LAN or public URL.

1. Prepare the [verified model mirror](../pocket-assets/README.md) outside this checkout. Camera questions use the optional VLM and its separate license. Budget about 1 GB for the full mirror. Run verification after each change.
2. On macOS, install the local Samantha and Daniel voices. On Linux, install `espeak-ng` and FFmpeg. These are offline preview voices for **Play** and local vision answers. Live pool playback uses the worker's Kokoro audio.
3. From the repository root, run the following commands. Wait for the ready line before connecting. Use Ctrl-C to exit.

```sh
export MIRROR="$HOME/.local/share/companion/pocket-sdk"
node scripts/pocket-assets/prepare.mjs --stage "$MIRROR" --with-vlm
node scripts/pocket-assets/prepare.mjs --verify "$MIRROR" --with-vlm
node scripts/pocket-bridge/serve.mjs --mirror "$MIRROR" --character mara --port 61773
```

| Client | How to connect | Camera input |
| --- | --- | --- |
| Unity project with `Assets/Apps/Avatar/Scripts/PocketAvatarPanel.cs` | Add **Companion Avatar → Pocket portrait panel** to an empty object, set **Local Origin** to `http://127.0.0.1:61773` and choose **Connect**. | Preview a single photo. Check orientation and choose Ask or discard. |
| Unreal Linux Development with `Deployment/museum/POCKET.md` | Use the Gallery map and `-JuneMuseum -PocketAvatar -PocketPort=61773`. | Choose **Gallery still** or enable `-PocketWebcam` for a one-shot V4L2 capture, review it, then choose **Ask**. |

## Keep the macOS speech engine ready

For local conversations, compile the optional AVFoundation helper with Xcode Command Line Tools. It keeps one speech synthesizer in memory and sends the same 24 kHz mono audio to the avatar and playback. Use the installed macOS English voices Samantha and Daniel. No cloud account or microphone is involved.

```sh
mkdir -p "$HOME/.local/bin"
clang -O2 -fobjc-arc -framework AVFoundation -framework Foundation \
  scripts/pocket-bridge/mac-speech.m -o "$HOME/.local/bin/companion-pocket-speech"
node scripts/pocket-bridge/serve.mjs --mirror "$MIRROR" --character nia \
  --mac-speech "$HOME/.local/bin/companion-pocket-speech"
```

Supply the absolute path of the helper you compiled. At startup the bridge silently synthesizes “Ready.” while loading the portrait. This primes the selected voice. Other voices load on first use. The helper reads each request on stdin and returns the audio in memory. Stop or Reset cancels any active synthesis and the next reply starts a fresh worker. An unavailable voice or failed helper reports an error. Omit the flag to use the ordinary system preview instead. The Hub pool uses its own speech path.

## Use native CPU inference for text

The developer bridge can run the [Pocket native library](../../packages/pocket-native/) on the same computer as the portrait. Chromium still renders the animated face with WebGPU. A persistent Python 3 worker uses the C ABI directly with one CPU thread, no inference server and no Python package dependencies. Use Python 3 from a trusted local installation.

For an Apple Silicon development build, set `LLAMA_CPP_DIR` to the pinned local llama.cpp checkout and `PACK` to the absolute path of the verified native pack. Run the following commands from the repository root. The pack must include `model.gguf`, `LLAMA-LICENSE` and `LIQUID-LICENSE`. Keep the portrait mirror and the pack outside the repository.

```sh
BUILD="$(mktemp -d)"
cmake -S packages/pocket-native -B "$BUILD/mac" -DCMAKE_BUILD_TYPE=Release \
  -DLLAMA_CPP_DIR="$LLAMA_CPP_DIR" -DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod
cmake --build "$BUILD/mac" --target pocket_native -j 2
find "$BUILD/mac" -name 'lib*.a' -print0 | xargs -0 xcrun libtool -static -o "$BUILD/all.a"
clang++ -dynamiclib -Xlinker -force_load -Xlinker "$BUILD/all.a" -o "$BUILD/libpocket_mac.dylib"
node scripts/pocket-bridge/serve.mjs --mirror "$MIRROR" --character omar \
  --native-library "$BUILD/libpocket_mac.dylib" --native-pack "$PACK" \
  --mac-speech "$HOME/.local/bin/companion-pocket-speech"
```

Use a library built from trusted sources. The native worker verifies the model and both license files against [the native pack manifest](../../packages/pocket-native/stage-pack.py) before loading the library. A successful startup reports `runtime: "gguf"` and `vision: false` in `GET /v1/state`. This mode accepts text, rejects camera requests and cannot be combined with the Hub pool. A native error stops the turn. It never sends the prompt to the browser language model or a remote provider.

The renderer and native model start together. A local exchange ends at the first sentence boundary or 48 generated tokens. The existing urgent-message guard runs before inference. Only the four most recent completed text exchanges can enter the next question, within the byte budget. The worker resets its model context each turn. Interrupting generation terminates the worker and the next question reopens it.

## Ask the local model

With a verified full mirror, wait for the local chat control. Type a question, then a follow-up such as “What was a floppy disk used for?” and “What did it look like?” Use Stop to interrupt and Reset to forget the conversation. The bridge holds the last four completed text exchanges in memory. Switching portraits also forgets them. The previous clips are discarded on stop, reset or portrait change. The shared safety response runs before local inference.

The native client checks `GET /v1/state` for `localChat: true`. This indicates the model files have the expected sizes. Run the verification command above for integrity. Send `{"op":"chat","text":"What was a floppy disk used for?"}` to `POST /v1/command`. Text is limited to 320 characters. The bridge accepts `{"op":"reset"}` during generation or playback. An accepted command returns 202. Poll for a fresh clip, response or error. Read-only Hub sessions reject commands. No Hub credentials are used for local chat.

A 512-pixel JPEG and a question go to the bridge only when requested. The renderer page cannot request camera or microphone permission. Its local model sees that one frame. It receives no conversation history or Hub key. Stop clears the response text and retained audio, cancels outstanding playback and interrupts local vision. The process holds up to four recent clips in memory for connected clients. The default macOS preview uses a temporary WAV removed after conversion. The optional persistent helper does not write a WAV. Run only one interactive client at a time. Explicit SSH forwarding makes the remote endpoint a recipient of any data you send through the tunnel.

## Run a private Hub conversation

Use the [existing Strix Halo worker and private broker](../strix-halo/README.md#optional-hub-pool-over-a-private-account-broker). This route needs operator-provided account access. No credential or device grant belongs in a project, command argument or player build. Never point a demo at an arbitrary WebSocket host.

- Prepare a private copy of the June worker model directory, including its original `voices/bf_emma.bin`, tokenizer and ONNX model. In a new **sibling** directory convert only the two checked styles. Copy the two new files into that private worker's `voices/` directory without overwriting any existing file.
- Set `HALO_POCKET=1`, `AVATAR_TTS_PYTHON`, absolute `AVATAR_JUNE_ONNX_DIR`, `HALO_HUB_SOCKET` and `HALO_LISTEN_SOCKET` on the worker. Leave the shared speech socket and dedicated Ollama settings unset. An optional `HALO_HUB_WARMUP=mara` or `leo` spends one readiness request with the selected prefix. It does not reserve hardware. Require verified Hub receipts to establish which host served the model.
- Privately forward the worker socket to the matching local loopback port. Use a port consistent with the configured worker origin. The example input files are headerless signed 16-bit little-endian mono PCM at 16 kHz, 0.25 to 20 seconds each. Only use recordings you have permission to send for recognition and inference.

```sh
node scripts/pocket-bridge/prepare-voices.mjs --mirror "$MIRROR" --out "$HOME/pocket-worker-styles"
# After starting the prepared worker and tunnel
node scripts/pocket-bridge/serve.mjs --mirror "$MIRROR" --character leo --pool-port 54766 first.pcm followup.pcm
```

Connect a native viewer with audio enabled. Press Enter in the terminal once per question. One session retains the conversation across turns. This mode disables bridge commands including camera input. The worker receives the recording for speech recognition, then sends the transcript and context to the Hub. Mara uses `af_heart` and Leo uses `am_michael`. The same 24 kHz audio drives motion and native playback. The command exits after the supplied turns. Close the tunnel, stop your temporary worker and revoke its test grant when finished.

## Check it

```sh
python3 -I -B scripts/pocket-bridge/native_chat_test.py
node --test scripts/pocket-bridge/*.check.mjs scripts/pocket-bridge/*.test.mjs scripts/strix-halo/*.check.mjs
```

[Protocol checks](protocol.check.mjs) cover image bounds, exact operation keys, rejected browser requests and read-only mode. [Playback checks](renderer.check.mjs) cover scheduling, surface replacement and cancellation. [Pool checks](pool.check.mjs) use a loopback fixture. [Session checks](../strix-halo/session.check.mjs) cover the two allowed roles, voices, privacy guard and warmup. These tests do not measure renderer speed.

For a hardware trial, measure process launch to first visible live portrait separately from loading the SDK, vision, speech and Qwen weights. Count changing portrait frames independently of encoded video fps. Measure voice gaps from the end of audible visitor speech to the first audible reply, including playback scheduling. Record the worker receipt and whether the model was already resident.
