"""Measure generation throughput independently of 25 Hz playback or encoding."""

import argparse
import json
import os
import time
import wave
from pathlib import Path

started = time.perf_counter()
os.environ.update(HF_HUB_OFFLINE="1", TOKENIZERS_PARALLELISM="false")
os.umask(0o077)
import numpy as np
import torch

from lite import FPS, HOP, PREFIX, RATE, Lite, gpu


def read(path):
    with wave.open(str(path)) as f:
        if (f.getsampwidth(), f.getnchannels(), f.getframerate()) != (2, 1, RATE):
            raise ValueError("Expected 16 kHz mono PCM16")
        samples = np.frombuffer(f.readframes(f.getnframes()), dtype="<i2")
        if not len(samples) or len(samples) != f.getnframes():
            raise ValueError("Empty or incomplete WAV")
        return samples.astype(np.float32) / 32768


def emit(**info):
    print(json.dumps(info), flush=True)


def elapsed(start):
    return round((time.perf_counter() - start) * 1000, 2)


def clip(model, src, dest, opt, first_clip):
    import av

    samples = read(src)
    total = (len(samples) + HOP - 1) // HOP
    if opt.chunks:
        total = min(total, model.block * opt.chunks)
    count = (total + model.block - 1) // model.block
    padded = np.pad(samples, (HOP * (opt.history - model.block - opt.look), HOP * (model.block + opt.look)))
    model.reset()
    costs = []
    cumulative = 0
    worst = 0
    first = time.perf_counter()
    if dest.exists():
        raise FileExistsError(dest)
    with av.open(str(dest), "w", format="mp4") as out:
        stream = out.add_stream("libx264", rate=FPS)
        stream.width = stream.height = model.side
        stream.pix_fmt = "yuv420p"
        stream.options = {"preset": "veryfast", "crf": "15", "tune": "zerolatency", "threads": "3"}
        for i in range(count):
            start = time.perf_counter()
            timings = {}

            def clock(name, start=start, timings=timings):
                torch.cuda.synchronize()
                timings[name] = round(elapsed(start) - sum(timings.values()), 2)

            index = i * model.block
            audio = padded[index * HOP : (index + opt.history) * HOP]
            rgb = model.infer(audio, opt.look, clock)
            cost = elapsed(start)
            costs.append(cost)
            if i == 0:
                timing = {"first_frame_process_ms": elapsed(started)} if first_clip else {}
                emit(first_frame_clip_ms=elapsed(first), std=round(float(rgb[0].std()), 3), **timing)
                if rgb[0].std() < 1:
                    raise ValueError("Blank frame")
            for j, pixels in enumerate(rgb[: total - index]):
                frame = av.VideoFrame.from_ndarray(pixels, format="rgb24")
                frame.pts = index + j
                for packet in stream.encode(frame):
                    out.mux(packet)
            clock("encode")
            cumulative += cost - model.block * 40
            worst = max(worst, cumulative)
            emit(chunk=i, stages_ms=timings, render_ms=cost, fps=round(model.block * 1000 / cost, 3))
        for packet in stream.encode():
            out.mux(packet)
    warm = costs[1:] or costs
    emit(
        frames=total,
        reuse_motion=opt.reuse_motion,
        fused_rope=opt.fused_rope,
        trim_decode=opt.trim_decode,
        side=model.side,
        steps=model.steps,
        block=model.block,
        warm_chunks=len(costs) - 1,
        generation_fps=round(1000 * total / sum(costs), 2),
        padded_frames=len(costs) * model.block - total,
        post_first_fps=round(1000 * (total - model.block) / sum(warm), 2) if len(costs) > 1 else None,
        post_first_slow_ms=round(max(warm), 2) if len(costs) > 1 else None,
        missed=sum(x > model.block * 40 for x in costs),
        block_budget_ms=model.block * 40,
        peak_lag_ms=round(worst, 2),
        video_output_fps=round(1000 * total / elapsed(first), 2),
        peak_torch_mib=round(torch.cuda.max_memory_allocated() / 2**20),
    )


def options():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--reference-cache", type=Path, help="Existing private 0700 portrait cache")
    cli.add_argument("--models", type=Path, default=Path("models"))
    cli.add_argument("--portrait", type=Path, required=True)
    cli.add_argument("--side", type=int, default=384)
    cli.add_argument("--steps", type=int, choices=[2, 4], default=4)
    cli.add_argument("--block", type=int, choices=[8, 16, 24, 32], default=24)
    cli.add_argument("--seed", type=int, default=71)
    cli.add_argument("--history", type=int, default=200)
    cli.add_argument("--look", type=int, choices=range(9), default=4)
    cli.add_argument("--chunks", type=int, default=0)
    cli.add_argument("--crop", type=int, default=78)
    cli.add_argument("--cpu-audio", action="store_true")
    cli.add_argument("--trim-decode", action="store_true", help="Decode one context latent instead of two")
    cli.add_argument("--reuse-motion", action="store_true", help="Carry two motion latents across blocks")
    cli.add_argument("--fused-rope", action="store_true", help="Use the pinned Triton operator on HIP")
    cli.add_argument(
        "--input", type=Path, nargs=2, metavar=("SPEECH_WAV", "VIDEO_MP4"), action="append", required=True
    )
    a = cli.parse_args()
    if not 60 <= a.crop <= 100:
        cli.error("Crop must be a percentage from 60 to 100")
    if a.side % 32 or not 192 <= a.side <= 512:
        cli.error("Expected a multiple of 32 between 192 and 512")
    if a.chunks < 0 or not a.block + PREFIX + a.look <= a.history <= 200:
        cli.error("Invalid audio context or chunk count")
    return a


@torch.inference_mode()
def main():
    opt = options()
    torch.set_num_threads(4)
    emit(gpu=gpu(), torch=torch.__version__, hip=torch.version.hip, init_ms=elapsed(started))
    torch.backends.cuda.enable_flash_sdp(False)
    torch.backends.cuda.enable_mem_efficient_sdp(False)
    torch.backends.cuda.allow_fp16_bf16_reduction_math_sdp(True)
    model = Lite(
        opt.models,
        torch.bfloat16,
        cpu_audio=opt.cpu_audio,
        reference_cache=opt.reference_cache,
        reuse_motion=opt.reuse_motion,
        fused_rope=opt.fused_rope,
        trim_decode=opt.trim_decode,
    )
    torch.cuda.synchronize()
    emit(model_ready_ms=elapsed(started))
    model.prepare(opt.portrait, opt.side, opt.block, opt.steps, opt.seed, opt.crop)
    torch.cuda.synchronize()
    emit(ready_ms=elapsed(started), reference_cache_hit=model.reference_cache_hit)
    for i, (src, dest) in enumerate(opt.input):
        clip(model, src, dest, opt, i == 0)


if __name__ == "__main__":
    main()
