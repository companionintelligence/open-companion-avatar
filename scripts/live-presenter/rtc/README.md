# Check video delivery in a single browser

This is an isolated WebRTC transport experiment. It runs two peer connections in the same Chromium page. The H.264 and VP8 paths use native WebRTC video. The JPEG reference uses complete images over an ordered reliable RTC data channel. Each uses the same source and receiver canvas. Nothing here changes the live presenter or connects to its servers.

## Reproduce

Use the checkout’s Playwright dependency and matching Chromium, ffmpeg and an approved, square MP4 of motion. No camera, microphone, network service, remote signaling server, STUN or TURN setup is needed. Use synthetic motion without private speech. The runner opens only the local movie, ignores audio, removes its temporary PNGs, and saves counts and timings in a **new** private directory.

```sh
node --test scripts/live-presenter/rtc/loopback.test.mjs
bench=scripts/live-presenter/rtc/benchmark.mjs
clip=/path/to/approved-square-motion.mp4
RTC_PRIME=0 node "$bench" "$clip" "$HOME/rtc-direct" H264 JPEG VP8 VP8 H264 JPEG JPEG VP8 H264
RTC_PRIME=1 node "$bench" "$clip" "$HOME/rtc-primed" H264 JPEG VP8 VP8 H264 JPEG JPEG VP8 H264
```

This order puts each format first, middle and last in a group of three. Each run uses fresh peers. A new browser is started for each command. The initial browser and source decode costs are outside all measurements. Run the commands multiple times in different order to characterize machine load and codec initialization. Unsupported or unexpected negotiated codecs fail the run.

## Read the results

- The sender preloads up to 125 pictures at 448 × 448 and submits them at 25 Hz. RTP requests a 2.5 Mbit/s ceiling and includes headroom for scheduler jitter. JPEG uses quality 0.87. The negotiated resolution can change during the run.
- A black and white frame number with complementary bits and two sentinels travels **inside the video**. Only receiver readback of that label counts as a delivered picture. Frames counted by the decoder can still miss a canvas presentation. JSON files retain the monotonic time samples. The full result includes missing IDs, repeats, reordering and invalid stamps.
- With `RTC_PRIME=1` the sender alternates solid colors until it receives two marker callbacks before releasing the clip. This adds measurable startup cost. Never show these markers to a viewer. A product implementation should preconnect during session setup, keep the local avatar visible and gate the switch on verified decoded video.
- `connectMs` measures peer setup. `primeMs` measures synthetic startup. `firstVerifiedMs` includes both and ends at the first verified **source** picture, which may have a number greater than 1. `firstMs` measures source picture 1 alone and remains null when missed.
- Percentiles cover **delivered** source pictures from encoder submission through receiver canvas stamp readback. Review missing frames alongside percentiles. Canvas readback adds overhead. These are local video timings, independent of audio, speech recognition, inference, server rendering, network distance and physical display scanout.
- Payload bytes include preflight pictures, exclude transport overhead and use RTP byte counts for video and JPEG body lengths for the data channel. PSNR compares the central 288 × 288 RGB crop of every tenth received source index to its matching original. It can miss degradation elsewhere.
- Implementation and power-efficiency fields are recorded when exposed by the browser. Chromium flags and successful H.264 negotiation alone cannot prove dedicated hardware encode or decode. Confirm with native GPU telemetry on the actual sender and receiver before making hardware claims.

Use these results to decide which codecs warrant a private end-to-end test. Preserve the current fallback until that test measures startup, burst loss, bandwidth adaptation and lip sync against the audio clock.

## Play a timed portrait over an existing WebRTC track

The opt-in [portrait adapter](remote-portrait.mjs) can receive a tagged H.264 portrait alongside the ordinary local head. It accepts an already authorized remote video element. It has no microphone, credential, signaling, peer selection or route management. It does not patch the live app or the JPEG bridge. A normal untagged track is incompatible.

1. Assign a turn tag from 1 to 254 using the application's existing control channel. Do not reuse a tag on the same track. Renew the track before wraparound. The tag is a stale-frame guard. It is not an authorization check.
2. Use a 448 × 480 sender canvas with explicit capture on a negotiated H.264 video track and a 448 × 448 receiver overlay while continuing to render the local head below. The header occupies 32 pixels **above** the original square. Keep the sender canvas and receiving video element off-screen. The adapter crops the header on display.
3. As the session connects, send at most 60 numbered probes at 40 ms intervals using `writePortrait(senderContext, tag, probeNumber)`, then request a captured frame. Await a receiver acknowledgment of `ready` before switching to real frames. This requires two **distinct** probe numbers. Let speech proceed independently. A timeout or failed negotiation leaves the local head active.
4. For each approved 25 fps source image, retain its original zero-based sequence number. Call `nextCaptureAt(index, releaseMs, lastSentMs)` on the sender. Use the time of first speech PCM as zero, and pass null for the first send time. A null result skips an expired picture. On the returned deadline use `writePortrait(senderContext, tag, index, image)` and request a frame. Drop a picture if a delayed callback leaves less than 36 ms of lead. Stop at 1,500 pictures per turn.
5. Create one receiver per utterance. The callback below only illustrates how to connect a pre-existing control channel and playback loop.

```js
import { attachPortrait } from './remote-portrait.mjs'

const layer = attachPortrait(remoteVideo, overlayCanvas, turnTag)

// While preflighting, acknowledge layer.ready once per live turn.
// From each normal local render callback, after speech actually starts
layer.tick(1000 * (audioContext.currentTime - firstScheduledSampleTime))

// On interruption, turn end, track replacement or connection failure
layer.close()
```

The first switch requires the current and next two pictures. A single stale frame can cover at most one additional 40 ms interval. After starvation the layer hides and waits for three contiguous pictures at the new playback time. The local head must keep running. The receiver owns and closes its image bitmaps, never the caller's remote track. Ended tracks, absent browser APIs, bad time inputs and paint errors leave the overlay hidden. Do not call `tick` with a negative time while waiting for playback.

## Reproduce a paced transport test

Use a private directory of approved sequential 448 × 448 JPEGs named `0.jpg`, `1.jpg` and so on, plus a separate JSON array of 120–250 monotonic numeric source release times in milliseconds from PCM start. Use a new private output directory. No originals are copied to the output.

```sh
node --test scripts/live-presenter/rtc/*.test.mjs
node scripts/live-presenter/rtc/replay-network.mjs "$PRIVATE_FRAMES" "$PRIVATE_TRACE" "$NEW_RESULTS"
```

The [browser runner](replay-network.mjs) decodes source JPEGs off the clock, negotiates two local peers, verifies the hidden probes and advances a silent Web Audio clock. It replays source bursts with a deterministic 20–44 ms upstream delay before pacing. The second trial omits source pictures 72–81 to simulate a 400 ms source outage. This models delivery timing and loss **before encoding**. It does not test network packet loss, a remote GPU, a real speaker or actual inference. H.264's configured ceiling is 60 fps, while submission is paced at least 37 ms apart on a nominal 25 Hz source timeline. The browser may downscale or drop pictures.

The reports keep startup, skipped expired images, deliberate omissions, frames received, first visible image, missed images after joining, fallback transitions and source-PTS lag separate. The latter records the Web Audio clock sample at the start of the draw callback. It is not glass-to-glass latency. The runner fails if the layer cannot restore after the outage, displays fewer than half of the original pictures, shows a repeated or stale picture, or negotiates the wrong codec. Inspect `missedAfterJoin` and decoded dimensions separately.
