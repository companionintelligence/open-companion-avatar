# SparkLive paired viewer adapter

Use this optional output for a native client that expects [SparkLive's paired WebSocket packets](https://github.com/Enntity/sparklive/blob/75f8d0e3bb5104e380178ce6b2abd376ca667d62/gateway/webrtc_gateway.py#L2038-L2061). It accepts already rendered video with its soundtrack. It does no neural inference, microphone capture, WebRTC negotiation, avatar editing, camera handling or voice-ahead streaming.

## Run locally

Run these commands from this folder. Use Python 3.11 or newer, uv and FFmpeg. The scripts declare their dependencies inline. If system FFmpeg is absent, add `--with imageio-ffmpeg==0.6.0` after `uv run`. The first run needs a package cache or network access for the dependencies.

```sh
uv run replay.py /path/to/recording.mp4
```

Connect one native viewer to `ws://127.0.0.1:8790/ws/stream?paired=1` without an Origin header. A file starts at the beginning when the viewer connects and can be replayed by reconnecting. Pass `--port 8792` if the default is occupied. Press Ctrl+C to stop. The viewer is receive-only. The service rejects browser origins, arbitrary Host values and other paths. Loopback trusts other native processes on the same machine. Use a single-user environment for private recordings.

For a live source, pipe a continuous WebM or Matroska stream containing both video and mono or stereo audio to `uv run replay.py -`. The adapter consumes the pipe once and exits when the viewer disconnects or the stream ends. The producer must send its stream header and use short clusters for low latency. This synthetic example sends a test pattern and tone.

```sh
ffmpeg -v error -re -f lavfi -i testsrc2=size=512x512:rate=25 \
  -f lavfi -i sine=frequency=440:sample_rate=44100 \
  -c:v mjpeg -threads:v 1 -c:a pcm_s16le -cluster_time_limit 80 \
  -f matroska pipe:1 | uv run replay.py -
```

Each binary message has a 10-byte little-endian header `<BIBI` with type 3, sequence number, activity flags and PCM length in bytes. It carries exactly 1,764 mono signed 16-bit samples at 44.1 kHz, then a 512 × 512 JPEG. One timestamp-matched pair goes out every 40 ms. The input is letterboxed without cropping and ends with its shorter track. Flag bit 0 estimates audio activity at 1% of full scale and may include background sound. Higher flags remain zero.

## Check compatibility

```sh
uv run test_paired.py -v
```

The independent receiver decodes every JPEG, checks sequence, sample count, silence, tone frequency and packet spacing, and rejects unpaired or browser connections. The second test plays live WebM before EOF and verifies a second viewer cannot join. The fixtures are synthetic and use temporary storage. These are loopback protocol checks, not a hardware decode test on a phone or headset.

## Cast Sasha live

Start [the Halo profile](../README.md) on the default port. Close other presenter tabs. Use a desktop with Chrome installed and the repository's Playwright dependency. In this directory run the following command, then connect the native viewer before starting the conversation.

```sh
node live.mjs | uv run replay.py -
```

Use the dedicated Chrome window to start a conversation. Only the marked local presenter is accepted. The source captures its canvas and mirrors Sasha's decoded 24 kHz voice buffers to a private audio track. A silent source keeps Chrome from buffering the video until the first answer. The visitor microphone and page chrome stay out of the cast. The viewer starts once the presenter audio context is running. If the viewer falls behind, the cast stops to bound memory use. Close the tab to stop. FFmpeg may report an incomplete final WebM cluster when a live tab closes. Re-run the command to reconnect.
