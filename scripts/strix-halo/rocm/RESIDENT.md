# Private resident presenter

Run a single presenter on a Linux Strix Halo host. The client opens a new tunnel for each visit. The service keeps FlashHead, the recognizer and the reference portrait in memory. A disconnected conversation loses its history. Supervision retries a failed renderer with delays of 3 to 60 seconds while voice remains available. The previous visitor's question is never replayed. See [resident and transport tests](../bridge.check.mjs), [session tests](../session.check.mjs) and [the warm-up gate](../startup.mjs).

## Prepare the worker

Complete the [base installation](README.md) first. The faster profile requires the matching ROCm Triton package and a C compiler. Set these arguments in the dedicated renderer wrapper after the trusted portrait and model arguments.

```sh
--side 512 --block 16 --crop 78 --steps 2 --fused-rope --reuse-motion --trim-decode --jpeg-quality 84 --detail
```

* The pinned Triton operator fuses normalization and rotary position encoding. The GPU handles audio features. The renderer retains the last two motion latents for the following block. The live stream always starts a new answer from the reference.
* The decoder skips eight context frames that would be discarded. This changes the context at the block boundary. Check blinking and head movement when selecting a portrait. For an alternate quality profile, remove `--trim-decode` and test `--block 24`. Resolutions refer to the generated RGB frames. No interpolation is involved.
* `--detail` applies mild edge contrast before compression. The native worker overlaps up to four JPEG encodes. A single writer handles the blink filter and publishes the results in frame order. Its input queue holds one additional block. Cancellation prevents queued images from entering the next reply. The [stream tests](test_stream.py) check output order, the lookahead limit and interruption. The final few frames may need a full block of compute. A started stream missing up to 16 frames gets one bounded extension of 800 ms to finish. This covers a full 640 ms block and 160 ms of transport. The bridge releases cancelled turns immediately. The extension does not hold audio playback.
* For the front-facing Sasha reference only, add `--blink-guard`. The [guard](blink.py) is calibrated to the 512 × 512, 78% crop and tested at 16 frames per block. It needs a clear eye pair before correcting washed-out lids. It estimates the lash position from the current image and can reuse a recent eyebrow strip for a severe blink. No extra future frames are buffered. The filter resets on the first frame of each turn. Leave it off for other portraits. Compare normal gaze, closing, closed and opening lids by stepping the same footage with and without the filter.
* For live benchmarks add `--timings` to the renderer. Each block emits its frame offset, useful frame count and elapsed milliseconds to standard error. These times cover the GPU and handoff to the encoder. They exclude the subsequent JPEG transfer and browser paint. A 16-frame block has a 640 ms display budget. A short final block still costs a full generation.

The [microphone tests](../../../apps/web/src/presenter/voiceGate.node.test.ts) and [playback tests](../../../apps/web/src/presenter/session.dom.test.ts) exercise the private profile. The balanced Halo client ends a hands-free utterance after 344 ms of quiet. Other clients and voice-first mode keep 440 ms. The first speech packet tells the client if a renderer accepted the turn. Only then can the balanced client use additional opening time. The wait stays bounded by the turn deadline and the speech timeout. Up to four frames of preparation help absorb network and compute jitter. A contiguous pair that arrives during the first audio interval can still start at frame zero. After a stall the normal recovery reserve applies.

The [browser playback tests](../../../apps/web/src/presenter/turn.node.test.ts) exercise a late handoff from Gaussian to 16-frame neural bursts, recovery after a stall and suppression of brief video flashes at the very end. The browser chooses an image using the current audio time and can skip incoming frames. Count the actual canvas draws when evaluating it.

Use [the temporal tests](test_lite.py) with the renderer dependencies and [the stream tests](test_stream.py) with plain Python. Reproduce throughput with `render.py` using the same side, steps, block, crop and three compute switches. Leave off the two JPEG options for that H.264 benchmark. Compare useful frames divided by elapsed time against 25 FPS. Check that each 16-frame block stays below 640 ms. Include a separate warm-up input to expose the first-block cost.

## Overlap weight loading

For the pinned local FP32 Lite and LTX checkpoints on little-endian systems, `--fast-load` starts packing BF16 weights on the CPU while Python imports PyTorch. The renderer validates tensor ranges through safetensors, checks both source and rounded values and uses strict module loading. It does not create a second copy of the model on disk. Copy [fastload.py](fastload.py) and [slabs.py](slabs.py) with the worker. Use verified model files and keep the input directory stable throughout startup.

Plan for roughly 4 GiB of temporary CPU buffers plus the GPU allocation, source reads and any concurrent models. The private machine profile enables this only when Linux reports at least 16 GiB available. The normal loader remains the default. Test both paths with the same inputs, fixed seed and frame count. Compare the output frame hashes and inspect startup stages before adopting it for other targets. Run `python -B -m unittest test_fastload test_lite test_blink test_stream test_cold_profile` in this folder with the runtime dependencies.

## Measure cold starts

Run this from the model directory with a private 16 kHz mono input. Deploy `cold_profile.py` beside `render.py`. Supply the source and output paths for the local installation.

```sh
python /path/to/render.py --profile-cold --require-cold --side 512 --block 16 \
  --steps 2 --reuse-motion --trim-decode --fused-rope --chunks 2 \
  --portrait guide.png --input test.wav first.mp4
```

See the [process-clock tests](test_cold_profile.py) and [weight staging tests](test_fastload.py). The parent starts the clock before spawning the renderer interpreter. The child records imports, GPU initialization, model loading, portrait preparation, audio features, diffusion, decoding and first RGB transfer. `--require-cold` exits unsuccessfully after writing the test clip if the result misses 2,000 ms, uses a cached portrait or has the wrong resolution. Omit it to compare slower profiles. Add `--fast-load` to time the parallel loader under the same conditions. Keep a cold launch separate from an already-running renderer or an existing session. OS file caches, Qwen4, the speech recognizer, Kokoro and the client are outside this measurement.

## Optional portrait cache

The worker and the benchmark accept `--reference-cache /absolute/private/directory`. Create a real directory with mode 0700 owned by the service account. The [cache tests](test_lite.py) cover reuse, invalidation and rejection of unsafe paths or invalid tensors. A cache entry is a private representation of the reference portrait. Keep it with the original authorized material. Input recordings, synthesized speech and conversation history never enter this cache.

A hit bypasses the reference encoding step. It still loads the model and executes a full first block before reporting readiness. Measure process starts with and without the cache before assuming an improvement. For the live worker, the cache choice is reported on standard error. Check the [worker implementation](stream.py) and the [reference loader](lite.py) for the exact stages.

## Service example

Choose absolute paths for this installation. Place the working copy in a mode-0700 directory owned by the user. Use the dedicated Qwen4 and Kokoro sockets from the [voice setup](../README.md). The account must be able to read the models and access the AMD render device. Start with a fully GPU-resident Qwen4 and verify its context before enabling unattended startup. The presenter does not evict other models.

This is an example user unit. Replace the paths and put the unit in the user's systemd configuration. Use a dedicated directory for the socket to avoid collisions. Keep the normal input-pipe lifetime switch unset in this mode.

```ini
[Unit]
Description=Private Companion Avatar on Strix Halo

[Service]
Type=simple
WorkingDirectory=%h/halo
UMask=0077
Environment=HALO_RESIDENT=1 HALO_PAGE_OVERLAP=1 HALO_PORT=54753
Environment=HALO_LISTEN_SOCKET=%h/halo/warm.sock
Environment=HALO_RENDERER=%h/halo/render.sh
Environment=HALO_OLLAMA_SOCKET=/run/path/to/private-ollama.sock
Environment=AVATAR_MUSEUM_SPEECH_SOCKET=%t/companion-avatar-speech/speech.sock
Environment=AVATAR_ASR_PYTHON=%h/recognizer/bin/python
Environment=AVATAR_ASR_MODEL_DIR=%h/recognizer/model
ExecStart=/absolute/path/to/node --experimental-strip-types scripts/strix-halo/serve.mjs
ExecStopPost=/bin/sh -c 'if test -S warm.sock; then rm -f -- warm.sock; fi'
Restart=on-failure
RestartSec=12
NoNewPrivileges=yes
LimitCORE=0

[Install]
WantedBy=default.target
```

Use `systemctl --user daemon-reload`, then `systemctl --user enable --now companion-halo.service`. Set `HALO_METRICS=1` for stage timings including the renderer warm event. Keep metrics private. The service uses an owner-only Unix socket. Only forward it to loopback on a trusted single-user machine. There is no application login on this private port. An example forward is `ssh -NT -o ExitOnForwardFailure=yes -L 127.0.0.1:54753:/absolute/path/to/halo/warm.sock my-halo`. Open [Sasha](http://127.0.0.1:54753/?presenter=sasha&latency=balanced). End the SSH session to close local access. To release the resident worker and disable future starts, run `systemctl --user disable --now companion-halo.service` on the host.

## Acceptance checks

1. Start with a new service process. Time the first page, verified voice readiness and the first neural image independently.
2. Close the browser, then open fresh client contexts and tunnels. Check the original worker PID is unchanged. Measure the first visible portrait and the controls before replaying real speech.
3. Meter input and output on the same sample clock, including endpoint detection. Report receipt, decoded draws and exported video cadence separately. Compare each reply against the expected image count, rounding up one image per 960 mono samples at 24 kHz.
4. Interrupt a reply and try a new turn. Confirm no stale frames or audio. The [automated bridge tests](../bridge.check.mjs) cover late output, close, worker recovery and the final partial block.

## Diagnose a late picture

In balanced mode the presenter can use the resting portrait during its jitter reserve. It reveals the first live picture within about 30 ms of scheduled speech when the reserve exceeds 45 ms. A delayed paint seeks to the current audio position. An interruption cancels the same paint loop. The reserve does not move the voice deadline.

A 16-frame burst represents 640 ms at 25 Hz. The balanced presenter uses a two-frame correction window before returning to the local rig. It can paint a JPEG that is 50 ms late without toggling renderers. If only two frames arrive at the opening it waits up to 100 ms for the third, within the existing deadline. Excess quiet time before a manual send reduces the video wait by up to 400 ms. The app sends the original audio. After two successive gains in buffered time across complete bursts it can resume with six frames in reserve. A repeated stall requires a larger reserve. The bridge allows a single 800 ms grace period for a final partial block or a progressing penultimate block. It cancels abandoned jobs. A native exchange that hangs for four seconds after warmup ends the child process so the supervisor can reload the renderer. Initial loading gets 90 seconds. The supervisor never resends the visitor's speech.

Check the same passage at full speed and at 0.25×. Measure both the opening hold and subsequent inter-frame intervals. Compare expected frames (round 24 kHz samples up in groups of 960), JPEG arrivals, visible frame indices, time on the local rig and frames in the exported clip. Report omissions and playback gaps even if the average model throughput exceeded 25 FPS. The optional lid repair only fits the calibrated front view. Check it with the exact deployed weights, crop and motion seed. A small mean RGB error can still change a blink.
