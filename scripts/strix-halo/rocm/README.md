# Live FlashHead Lite on Strix Halo

This optional profile accepts an authorized reference portrait and renders a talking face on one AMD Radeon 8060S. The local Gaussian rig can start a conversation before the neural worker is ready. Both use the same synthesized speech. The worker receives 24 kHz mono samples from Kokoro. It never receives a microphone recording, transcript, user ID, model key or camera feed.

See the [native HIP worker](native/README.md) for the fixed 512 × 512 profile, offline export, build and fresh-process checks.

See the [resident 512 × 512 profile](RESIDENT.md) for continuous availability, a private Linux user service and the faster decoding options.

## Prepare a private Linux installation

Use a single-user environment with a working ROCm PyTorch installation. Verify the actual user has access to the GPU, including the render node and KFD. The worker checks for HIP and gfx1151. The Python API still calls the device `cuda` under ROCm. No NVIDIA binaries, CUDA extensions, xFuser, TensorRT or FlashAttention installation is needed.

* Use the [pinned SoulX code](https://github.com/Soul-AILab/SoulX-FlashHead/tree/8ca0f753181ec972eb6eff8455638f0878a74317) on PYTHONPATH. Verify the checkout before running. A disposable module copy omits the distributed imports and computes rotary position arithmetic in FP32. The original file must match the pinned hash. The source checkout stays untouched.
* Supply the local [Lite and LTX checkpoints](https://huggingface.co/Soul-AILab/SoulX-FlashHead-1_3B/tree/74d81686a7bd750b276ec1ade295bc4077c5868a) and [Wav2Vec2](https://huggingface.co/facebook/wav2vec2-base-960h/tree/22aad52d435eb6dbaf354bdad9b0da84ce7d6156). Review [component licenses](https://huggingface.co/Soul-AILab/SoulX-FlashHead-1_3B#component-licenses), including the separate VAE terms. Model files, voice recordings, generated videos and portraits stay outside this repository. Only use trusted checkouts and model files. No model downloads occur at startup.
* Tested on Python 3.12 with PyTorch 2.8.0 for ROCm 7.2, matching torchvision, Transformers 4.57.3, Diffusers 0.35.2, tokenizers 0.22.2, safetensors 0.8.0, soxr 1.2.0, NumPy 2.x, Pillow, einops and PyAV 16.1.0. Install the GPU stack first. Keep other dependencies in a dedicated virtual environment. Use the ROCm installation's actual library path.

Expected local layout, including matching configuration files for each component:

```text
models/
  SoulX-FlashHead-1_3B/
    Model_Lite/{config.json,diffusion_pytorch_model.safetensors}
    VAE_LTX/{config.json,diffusion_pytorch_model.safetensors}
  wav2vec2-base-960h/{config.json,model.safetensors,preprocessor_config.json}
```

## Reproduce the benchmark

Run from this directory with the private model root and trusted source paths set. Each input is mono PCM16 WAV at 16 kHz. Each output is a **silent** 25 Hz MP4 in a new file. Use an isolated speech stem to drive the avatar, then mux the conversation mix on the same timeline for a review video. Do not drive the mouth from both voices.

```sh
export PYTHONPATH=/path/to/SoulX-FlashHead
export LD_LIBRARY_PATH=/opt/rocm/lib:${LD_LIBRARY_PATH:-/usr/lib}
export MIOPEN_FIND_MODE=2
python -B test_stream.py
python render.py --models /path/to/models --portrait /path/to/guide.png \
  --input warmup.wav warmup.mp4 --input reply.wav reply.mp4
```

Each block conditions on the previous nine motion frames and four frames of audio lookahead. The renderer uses the actual Wav2Vec2 hidden states, denoises the new latents, decodes them with LTX, and re-encodes the tail for continuity. At 25 Hz, 24 frames have a 960 ms budget. The four-step recording profile uses 384 × 384 pixels and a centered crop retaining 78% of the shorter side. Use `--crop 100` for a tightly framed source. Small faces may show weak articulation. Options include `--side 512`, `--block 16`, `--steps 2`, and `--cpu-audio`. Check the result visually after changing any of them.

The timer synchronizes the GPU between stages. Generation FPS counts useful frames over model time. Final padding is reported separately. Video output FPS counts frames actually written over elapsed clip time including encoding. The first clip reports process startup from before tensor library imports. Each clip also reports its own time to first block after model setup. Measure file system coldness, resident inference services and the browser separately. A movie's nominal 25 Hz stream and a warm throughput average alone do not prove real-time delivery.

## Connect the live app

Create a private executable wrapper with absolute paths to the environment, module, models and portrait. The wrapper must not emit anything to stdout. Adapt the paths to the local host.

```sh
#!/bin/sh
set -eu
umask 077
export PYTHONPATH=/path/to/SoulX-FlashHead
export LD_LIBRARY_PATH=/opt/rocm/lib
export MIOPEN_FIND_MODE=2
exec /path/to/venv/bin/python -u /path/to/scripts/strix-halo/rocm/stream.py \
  --models /path/to/models --portrait /path/to/guide.png
```

Set `HALO_RENDERER` to the executable's absolute path, set `HALO_PAGE_OVERLAP=1`, and follow [the voice service instructions](../README.md). Open the printed URL. **Compare** toggles the two canvases. When the renderer warms, an unused reservation can upgrade. If the worker was still cold when the question reached the server, that answer stays on the Gaussian rig. With `latency=balanced`, the browser allows a bounded window to show neural video before speech starts. Use `latency=voice` to prioritize immediate speech. Omit HALO_RENDERER entirely for the Gaussian-only profile.

The live worker defaults to 16 frames, two denoising steps and JPEG quality 74. Use `--jpeg-quality` from 50 to 95 to trade transmission time against fine detail. The 16-frame block must arrive within 640 ms on average. Monitor frame arrival times and actual draws as well as generation speed. It queues RGB frames for JPEG encoding before preparing the next block. A single JSON-lines connection on private pipes carries start, audio, end and cancel messages. Frame numbers are zero-based with 40 ms timestamps. The worker pads the last block internally and returns only the number of frames covered by the speech. Cancel invalidates queued work and in-flight frames. A failed or delayed renderer leaves voice available. The accompanying Node tests cover stale packets, stalls, warm upgrades, cancellation and speech continuity. Confirm actual playback by counting decoded draws while the audio clock advances, including fallbacks.
