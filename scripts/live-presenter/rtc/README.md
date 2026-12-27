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
