# Neural avatar plugins

Neural avatars run beside the 3D ones. A **front end** draws or plays a portrait in the page. A **back end** lends a stronger graphics chip to it. One [catalog](../packages/neural/src/catalog.ts) lists every build of both, and [one set of rules](../packages/neural/src/suggest.ts) decides what a browser and a computer can run. The 3D avatars don’t depend on any of it.

## See what to install

```sh
pnpm neural
```

It checks this computer and suggests one build for each job. To check another computer, add `--ssh user@host`. Nothing is installed or changed there. Add `--commercial` to leave out noncommercial models, or `--json` for a program to read. It needs Node 22.18 or newer.

| Answer | Meaning |
| --- | --- |
| Yes | Measured on this chip, and fast enough |
| Should | Meets the requirements. Nobody has timed it on this chip |
| Too slow | Measured on this chip, and can’t keep up with speech |
| Untried | The right kind of chip, but it has no adapter here. Never suggested |
| No | Can’t run here, with the reason |

In the [neural window](NEURAL-WINDOW.md), **Portraits** does the same for the browser. **Find a render host** adds the computer. The page contacts no host before that button. [Rules](../packages/neural/src/suggest.node.test.ts), [hardware](../scripts/neural-host/hardware.test.mjs) and [window](../apps/web/src/neural/frontEnds.dom.test.tsx) tests cover this.

## What is in the catalog

| Plugin | Job | Runs on | State |
| --- | --- | --- | --- |
| Gaussian head | Live portrait | WebGL 2 | In the app |
| Pocket Avatar | Live portrait | WebGPU with 16-bit shaders | In the app, [optional files](NEURAL-WINDOW.md#install-and-verify) |
| SoulX-FlashHead Lite | Live portrait | NVIDIA, AMD Radeon 8060S or Navi 31 on Linux | Render host |
| Ditto | Live portrait | NVIDIA on Linux | Render host, too slow on the card we timed. Noncommercial |
| Wav2ARKit | Face motion for 3D avatars | Processor | [Its own service](../scripts/neural-face/README.md), not the render host |
| LAM | Heads from photos | Mac | By hand |
| LongCat Avatar 1.6 | Recorded clips | Mac with 64 GB or more | By hand |
| Joi C1-Avatar Turbo | Live portrait | NVIDIA, 16 GB or more | Listed. Its licence excludes the US, EU, UK and South Korea |
| MuseTalk, SparkLive | Live portrait | NVIDIA | Listed |
| EchoMimicV2, Duix Avatar, MagiHuman | Recorded clips | NVIDIA | Listed |

Timings are our own. Each one in the catalog names the chip it came from. A maker’s claim only appears as a note.

## Run a render host

The host starts a model and lends it to one window. On your own computer it listens on `127.0.0.1:18970` and answers only the pages you name. [On a Hub](#use-it-from-a-hub) it listens on a private socket instead. It can run the model on this computer or over SSH on another one. Create `~/.config/companion-avatar/neural.json`:

```json
{
  "origins": ["http://localhost:5173"],
  "ssh": "user@gpu-computer",
  "builds": {
    "flashhead-cuda-512": {
      "head": "jane",
      "command": "/path/to/start-flashhead.sh"
    }
  }
}
```

Leave out `ssh` to use this computer. `head` picks the voice, and the Gaussian head that takes over when a picture is late. `command` starts the worker. Anyone who can edit this file can run commands as you, so keep it private.

```sh
pnpm neural serve
```

One window uses the host at a time. A model stays loaded for five minutes after its window closes. Safari doesn’t let a secure page open this connection, so use Chrome or a local page. [Host tests](../scripts/neural-host/server.test.mjs) cover the page check, limits, interruption and a worker that dies.

### FlashHead on NVIDIA

1. Check out [SoulX-FlashHead at 8ca0f75](https://github.com/Soul-AILab/SoulX-FlashHead/tree/8ca0f753181ec972eb6eff8455638f0878a74317) and install it in its own Python environment with `soxr` and `opencv-python`.
2. Download [the Lite model at 74d8168](https://huggingface.co/Soul-AILab/SoulX-FlashHead-1_3B/tree/74d81686a7bd750b276ec1ade295bc4077c5868a) (`Model_Lite`, `VAE_LTX` and the JSON files) and [Wav2Vec2 at 22aad52](https://huggingface.co/facebook/wav2vec2-base-960h/tree/22aad52d435eb6dbaf354bdad9b0da84ce7d6156) into one folder. Review the model’s component licences.
3. Copy [workers](../scripts/neural-host/workers) to the computer and make the start script:

```sh
#!/bin/sh
exec /path/to/venv/bin/python /path/to/workers/flashhead_cuda.py \
  --code /path/to/SoulX-FlashHead --models /path/to/models --portrait /path/to/face.png
```

FlashHead imports xFuser even on one card. If you don’t want to install it, apply [single-gpu.patch](../scripts/neural-host/workers/single-gpu.patch) to the checkout.

### FlashHead on AMD

The [ROCm worker](../scripts/neural-host/workers/rocm/test_stream.py) accepts Radeon 8060S (`gfx1151`) or Navi 31 (`gfx1100`). Use `flashhead-rocm-384` for the 8060S.

1. Install ROCm 7.2 with a matching PyTorch 2.8, then Transformers 4.57.3, Diffusers 0.35.2, safetensors, soxr, einops and Pillow in their own Python environment.
2. Check out FlashHead and download the models as above. This worker needs neither xFuser nor the patch. It expects the models in `SoulX-FlashHead-1_3B` and `wav2vec2-base-960h` inside one folder, and checks that the source is the pinned one.
3. Make the start script:

```sh
#!/bin/sh
export PYTHONPATH=/path/to/SoulX-FlashHead LD_LIBRARY_PATH=/opt/rocm/lib MIOPEN_FIND_MODE=2
exec /path/to/venv/bin/python -u /path/to/workers/rocm/stream.py \
  --models /path/to/models --portrait /path/to/face.png
```

At 384 px the worker defaults to four denoising steps per 24-frame block and JPEG quality 88. To keep that profile when updating an older launch script, remove its `--block 16` and `--steps 2` overrides. For a reference already framed like its Gaussian portrait, add `--crop 100`. Try `--steps 3` if the host falls behind. [Profile and packet-clock tests](../scripts/neural-host/workers/rocm/test_stream.py) cover defaults, overrides and the last partial block.

On the 8060S add `--side 512` for `flashhead-rocm-512`. It looks sharper, but it makes 13 to 17 pictures a second, so the Gaussian head shows more often.

#### Radeon RX 7900 XTX, one or two cards

Use `flashhead-rdna3-384`. The [phone call host](../scripts/live-presenter/call-flash.mjs) requests 16-frame blocks, four steps and JPEG quality 89. The [hardware probe](../scripts/neural-host/hardware.test.mjs) pairs each AMD render node with its own chip and VRAM. The [selector](../packages/neural/src/suggest.node.test.ts) checks a matching card even on mixed systems. Reserve 9 GB of free VRAM per worker. Each worker loads its own model.

For this build we used Python 3.12, PyTorch 2.8.0 from the ROCm 6.4 wheel index, and the same other packages, pinned source and local model directories as above. Replace the paths in this launcher, keep it outside the web root, then mark it executable. Set the host command to `/path/to/launch 0 /path/to/portrait.jpg --crop 100`. Use index 1 for the second card. The [driver](../scripts/neural-host/server.test.mjs) discards delayed frames, even if two windows reuse a turn name.

```sh
#!/bin/sh
set -eu
export ROCR_VISIBLE_DEVICES="$1"
portrait="$2"
shift 2
export PYTHONPATH=/path/to/SoulX-FlashHead MIOPEN_FIND_MODE=2
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=4
exec /path/to/venv/bin/python -u /path/to/workers/rocm/stream.py \
  --arch gfx1100 --models /path/to/models --portrait "$portrait" "$@"
```

The standard render host runs one worker at a time. To check two cards together without opening a port, use the [dual-worker test](../scripts/neural-host/check-rocm.mjs). It needs ffmpeg and a local portrait. Run it when the cards are available.

```sh
node scripts/neural-host/check-rocm.mjs /path/to/launch /path/to/portrait.jpg 16
```

With the original two-step settings, the bundled Mara reference and three repetitions of the bundled 71-frame recording per GPU, two RX 7900 XTX workers running together produced 39.8–41.2 frames per second each. Warm-up took about 14 seconds. The first JPEG arrived 295–323 ms after submitting speech to an already warm worker. In a second run with eight-frame blocks and a 78% crop the first JPEG took 226–258 ms, at 27.1–28.1 frames per second. These timings exclude speech recognition, conversation, synthesis and phone playback.

### Ditto

1. Check out [Ditto at c3e47ee](https://github.com/antgroup/ditto-talkinghead/tree/c3e47eee2e626500017a0556b470d6d4182f85e8) and apply [ditto.patch](../scripts/neural-host/workers/ditto.patch).
2. Download `ditto_cfg` and `ditto_pytorch` from [its models at e4a2f60](https://huggingface.co/digital-avatar/ditto-talkinghead/tree/e4a2f60328ee7c32af585ac4b3cce299e4c8e254).
3. Start `ditto_cuda.py` with the same three options as above.

## Use it from a Hub

A phone or another computer can’t reach `127.0.0.1` on the Hub. Avatar’s own server passes its requests on through a Unix socket, so the host never opens a network port.

1. On the Hub’s computer, add `"socket"` to `neural.json`, with an absolute path in a folder only you can open. `origins` isn’t needed, because the server accepts its own page and the sites in `APP_ALLOWED_ORIGINS`.
2. Mount that folder into the proxy container, and set `APP_NEURAL_SOCKET` to the socket’s path inside it. The [store listing](../marketplace/ci-spatial-companion-webxr/docker-compose.json) mounts the app’s `data/neural` folder and expects `host.sock`.
3. Run `pnpm neural serve` on the Hub’s computer.

**Find a render host** asks the app’s server first, then this computer. Anyone who can open the Avatar app can then use the host, one window at a time. [Proxy tests](../apps/proxy/test/neural.test.ts) cover the page check.

## How a line plays

Choose **Portraits → Find a render host**, then select a FlashHead portrait. Selecting a hosted portrait allows its generated voice to travel to that render host. The client sends 24 kHz audio only. It keeps text, photos and microphone recordings on the device.

1. The matching Gaussian head speaks as soon as the local voice is ready. It continues animating under the video. FlashHead can finish loading during a line.
2. The browser sends a later portion of the synthesized line to FlashHead. The first line gives the renderer 1.2 seconds to prepare. Subsequent lines use the measured first picture delay with five frames of margin and a minimum lead for the renderer. Short replies can stay entirely Gaussian.
3. The browser shows FlashHead when a picture matches the current audio time and the next two pictures are ready. A picture more than 85 ms late gives way to Gaussian. After a stall, the browser waits for 800 ms of consecutive pictures before showing FlashHead again, or the entire remaining line if shorter. It stays with Gaussian when fewer than 520 ms remain. Audio keeps playing once through either face.
4. **Stop** returns to Gaussian and cancels the turn. A disconnected host leaves the conversation local. Reselect the hosted portrait to reconnect. Ditto keeps its original buffered playback with a three-second limit.

On a compatible ROCm host, the [speech queue](../apps/web/src/neural/replySpeech.dom.test.ts) can prepare one more generated clip during playback. The browser appends that audio to the same portrait request when available. Camera time follows the exact cumulative sample count, including clips that end between pictures. The host caps the combined request at 30 seconds. Late synthesis, a disconnect or an older host can leave the next clip to use the ordinary playback path. [Host protocol tests](../scripts/neural-host/server.test.mjs) cover continuation, length limits and cancellation.

[FlashHead transition tests](../apps/web/src/neural/hosted.dom.test.ts) · [Timing tests](../apps/web/src/neural/hosted.node.test.ts) · [Host selection tests](../apps/web/src/neural/frontEnds.dom.test.tsx)

## Add a plugin

1. Add an entry to the [catalog](../packages/neural/src/catalog.ts). Leave `measured` empty until somebody has timed it, and use `support: 'none'` until it has an adapter.
2. For a model that runs in the page, add a [front end](../apps/web/src/neural/frontEnds.ts). It loads into an element and returns `speak`, `stop` and `destroy`.
3. For a model that runs on a host, write a worker with [speech.py](../scripts/neural-host/workers/speech.py) and name its build in [drivers.mjs](../scripts/neural-host/drivers.mjs). The page needs no change.
4. Time it on real hardware and add the result with the chip’s name.
