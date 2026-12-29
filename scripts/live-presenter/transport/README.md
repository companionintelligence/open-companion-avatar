# Native presenter transport

This standalone adapter sits between a private renderer and the existing JPEG player. It accepts H.264 in a pipe and writes one JPEG per picture. No listener, account, server name, model, speech or portrait is included. The codec runs on the CPU using FFmpeg and libjpeg-turbo. This is an optional host component and has no effect on a normal browser build.

## Build and verify

Use a C++17 compiler, Bash, Node 22 or newer, pkg-config, FFmpeg development libraries (libavcodec, libavutil and libswscale), libjpeg-turbo 3 and json-c. Generating the synthetic test clip also requires the ffmpeg CLI with libx264. Run these commands in this directory.

```sh
bash build.sh
node make-probe.mjs
node test-decoder.mjs
node test-adaptive.mjs
```

The decoder test fragments a synthetic packet, waits for output before sending more input, checks ordered decoding, turn cancellation and direct JPEG passthrough, and rejects malformed input. The adaptive test simulates load and checks the local calibration. A busy calibration is a valid outcome.

## Connect a renderer

Launch `./native-relay` as a child with stdin and stdout pipes. Stream one JSON header ending in LF followed immediately by exactly `bytes` bytes of payload. Cap a header at 128 KiB and a packet at 1 MiB. Keep stderr separate and close the pipeline on child failure. Use a trusted renderer, one active turn per relay, bounded queues and an independent audio clock.

For a new turn send a `ready` event with zero payload. For compressed pictures the header looks like this.

```json
{"event":"frame","transport":"h264","id":"sample","seq":0,"pts_ms":0,"bytes":12345,"level":87,"aperture":0.03}
```

Each packet is a single 448 × 448 Annex B H.264 access unit, 8-bit YUV 4:4:4, BT.601 limited range, 25 fps, without B-frames or decode delay. Begin each turn with an independent IDR including parameter sets. Increment `seq` by one and `pts_ms` by 40. Use a unique ID per turn with at most 750 pictures. The JPEG quality range is 65–92. The relay keeps timing and landmarks, removes `transport` and `level`, and reports `bytes`, `hop_bytes` and `relay_ms`. Direct JPEG packets omit `transport` and pass through unchanged. Send `end` or `cancel` before the next turn.

## Select the transport

```js
import { Adaptive } from './adaptive.mjs'
import { probe } from './probe.mjs'
const controller = new Adaptive(probe)

// At the beginning of a turn, choose once and pass this mode to the encoder.
const mode = controller.choose(448, actor)
const packets = []
// Record each received image. Use monotonic times in milliseconds.
packets.push([seq, receivedMs, producedMs, wireBytes, jpegBytes, relayMs])
// At the end of a complete turn, update the controller.
const result = controller.end(mode, packets, 448, actor)
```

Start the controller during renderer warmup. It checks sixteen local synthetic images in a separate decoder without holding speech. Pending, missing or slow calibration selects JPEG. Under local conversion pressure the next turn can bypass AVC. Background probes use increasing cooldowns. If an actor's compressed byte count exceeds JPEG, that actor remains on JPEG for the session. Use `choose` again at every turn because a probe may have completed after the last result. Leave cancelled turns out of the feedback loop.

Each packet must have both host timestamps. Diagnostics subtract the first timestamp on each host. A late image crossed its frame deadline relative to picture zero. This excludes any player lead and does not measure audible response time. Direct JPEG can cost substantially more bandwidth. Both transports need adequate capacity.
