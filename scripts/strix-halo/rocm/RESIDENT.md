# Private resident presenter

Run a single presenter on a Linux Strix Halo host. The client opens a new tunnel for each visit. The service keeps FlashHead, the recognizer and the reference portrait in memory. A disconnected conversation loses its history. Supervision retries a failed renderer with delays of 3 to 60 seconds while voice remains available. The previous visitor's question is never replayed. See [resident and transport tests](../bridge.check.mjs), [session tests](../session.check.mjs) and [the warm-up gate](../startup.mjs).

## Prepare the worker

Complete the [base installation](README.md) first. The faster profile requires the matching ROCm Triton package and a C compiler. Set these arguments in the dedicated renderer wrapper after the trusted portrait and model arguments.

```sh
--side 512 --block 16 --crop 78 --steps 2 --fused-rope --reuse-motion --trim-decode --jpeg-quality 84 --detail
```

* The pinned Triton operator fuses normalization and rotary position encoding. The GPU handles audio features. The renderer retains the last two motion latents for the following block. The live stream always starts a new answer from the reference.
* The decoder skips eight context frames that would be discarded. This changes the context at the block boundary. Check blinking and head movement when selecting a portrait. For an alternate quality profile, remove `--trim-decode` and test `--block 24`. Resolutions refer to the generated RGB frames. No interpolation is involved.
* `--detail` applies mild edge contrast before compression. The encoder works on a separate thread with a one-block queue. Cancellation prevents queued images from entering the next reply. The final few frames may need a full block of compute. A started stream missing fewer than 16 frames gets one bounded extension of 400 ms to finish. This leaves the speech deadline unchanged.

The [browser playback tests](../../../apps/web/src/presenter/turn.node.test.ts) exercise a late handoff from Gaussian to 16-frame neural bursts, recovery after a stall and suppression of brief video flashes at the very end. The browser chooses an image using the current audio time and can skip incoming frames. Count the actual canvas draws when evaluating it.

Use [the temporal tests](test_lite.py) with the renderer dependencies and [the stream tests](test_stream.py) with plain Python. Reproduce throughput with `render.py` using the same side, steps, block, crop and three compute switches. Leave off the two JPEG options for that H.264 benchmark. Compare useful frames divided by elapsed time against 25 FPS. Check that each 16-frame block stays below 640 ms. Include a separate warm-up input to expose the first-block cost.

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
