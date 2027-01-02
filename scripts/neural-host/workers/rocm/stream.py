"""One private JSONL client. The audio input here is synthesized speech only."""

import argparse
import base64
import io
import json
import os
import sys
import threading
from pathlib import Path


def select_gpu(torch, device, expected=None):
    """Choose one visible ROCm device before allocating weights or creating tensors."""
    if not torch.version.hip or not 0 <= device < torch.cuda.device_count():
        raise RuntimeError("Requires a visible ROCm device and a HIP build of PyTorch")
    arch = torch.cuda.get_device_properties(device).gcnArchName.split(":")[0]
    if arch not in ("gfx1151", "gfx1100") or (expected is not None and arch != expected):
        raise RuntimeError(f"Unsupported FlashHead device {device}: {arch}")
    torch.cuda.set_device(device)
    return arch


def parse_args(argv=None):
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--device", type=int, default=0, help="Index within the visible ROCm devices")
    cli.add_argument("--arch", choices=("gfx1100", "gfx1151"), help="Require this architecture")
    cli.add_argument("--models", type=Path, required=True)
    cli.add_argument("--portrait", type=Path, required=True)
    cli.add_argument("--side", type=int, choices=(320, 352, 384, 416, 448, 512), default=384)
    cli.add_argument("--block", type=int, choices=(8, 16, 24))
    cli.add_argument("--steps", type=int, choices=(2, 3, 4))
    cli.add_argument("--crop", type=int, default=78)
    cli.add_argument("--seed", type=int, default=71)
    cli.add_argument("--jpeg-quality", type=int)
    args = cli.parse_args(argv)
    # Two updates can leave the eye and mouth regions smeared during motion.
    # At 384px, amortize four denoising steps over a longer block. The other
    # shapes keep their previous latency budget. Explicit flags take precedence.
    if args.block is None:
        args.block = 24 if args.side == 384 else 16
    if args.steps is None:
        args.steps = 4 if args.side == 384 and args.block == 24 else 2
    if args.jpeg_quality is None:
        args.jpeg_quality = 88 if args.side == 384 else 74
    if not 50 <= args.jpeg_quality <= 95:
        cli.error("Expected JPEG quality between 50 and 95")
    if not 60 <= args.crop <= 100:
        cli.error("Expected a crop percentage of 60 to 100")
    return args


# Keep third-party progress reports out of the protocol.
def start():
    wire = os.fdopen(os.dup(1), "wb", buffering=0)
    os.dup2(2, 1)
    os.umask(0o077)
    os.environ.update(HF_HUB_OFFLINE="1", TOKENIZERS_PARALLELISM="false")
    import torch

    from lite import HOP, Lite

    args = parse_args()

    def send(**packet):
        data = memoryview(json.dumps(packet, separators=(",", ":")).encode() + b"\n")
        while data:
            data = data[wire.write(data) :]

    select_gpu(torch, args.device, args.arch)
    torch.set_num_threads(4)
    torch.backends.cuda.enable_flash_sdp(False)
    torch.backends.cuda.enable_mem_efficient_sdp(False)
    torch.backends.cuda.allow_fp16_bf16_reduction_math_sdp(True)
    import numpy as np
    import soxr

    with torch.inference_mode():
        model = Lite(args.models, torch.bfloat16, cpu_audio=False)
        model.prepare(args.portrait, args.side, args.block, args.steps, args.seed, args.crop)
        # Run the exact shape once before marking the worker available.
        initial = model.infer(np.zeros(200 * HOP, dtype=np.float32), 4, lambda _: None)
        send(event="warm", jpeg=jpeg(initial[0], args.jpeg_quality))
        queue = Turns(args.block)
        reader = threading.Thread(target=queue.read, args=(sys.stdin.buffer,), daemon=True)
        reader.start()
        while job := queue.next():
            uid, data, offset, count, final = job
            del job
            if offset == 0:
                model.reset()
            if count:
                wave = np.frombuffer(data, dtype="<i2").astype(np.float32) / 32768
                audio = soxr.resample(wave, 24000, 16000)

                def publish(rgb, uid=uid, count=count, offset=offset, final=final):
                    for i, frame in enumerate(rgb[:count]):
                        if not queue.active(uid):
                            return False
                        send(
                            event="frame",
                            id=uid,
                            seq=offset + i,
                            pts_ms=40 * (offset + i),
                            jpeg=jpeg(frame, args.jpeg_quality),
                        )
                    return not final and queue.active(uid)

                model.infer(audio, 4, lambda _: None, publish)
                del wave, audio
            del data
            if final and queue.active(uid):
                send(event="end", id=uid, frames=offset + count)


def jpeg(rgb, quality=74):
    from PIL import Image

    buf = io.BytesIO()
    Image.fromarray(rgb).save(buf, format="JPEG", quality=quality)
    return base64.b64encode(buf.getvalue()).decode("ascii")


class Turns:
    """Bounded sliding window. Arrival of cancel invalidates even in-flight GPU work."""

    def __init__(self, block):
        self.cv = threading.Condition()
        self.block = block
        self.uid = None
        self.pcm = bytearray()
        self.closed = False
        self.offset = 0
        self.ended = self.done = False

    def read(self, source):
        try:
            while True:
                line = source.readline(4_000_001)
                if not line:
                    return
                if len(line) > 4_000_000 or not line.endswith(b"\n"):
                    raise ValueError("Oversized or partial command")
                self.feed(json.loads(line))
        finally:
            with self.cv:
                self.closed = True
                self.uid = None
                self.pcm.clear()
                self.cv.notify_all()

    def feed(self, p):
        uid = p["id"]
        if not isinstance(uid, str) or not 0 < len(uid) <= 80:
            raise ValueError("Invalid turn")
        with self.cv:
            if p["op"] == "start":
                self.uid = uid
                self.offset = 0
                self.ended = self.done = False
                self.pcm.clear()
            elif uid != self.uid:
                return
            elif p["op"] == "cancel":
                self.uid = None
                self.pcm.clear()
            elif p["op"] == "audio" and not self.ended:
                block = base64.b64decode(p["pcm"], validate=True)
                if not block or len(block) % 2 or len(self.pcm) + len(block) > 60 * 48000:
                    raise ValueError("Expected at most 60 seconds of PCM16")
                self.pcm.extend(block)
            elif p["op"] == "end" and not self.ended:
                self.ended = True
            else:
                raise ValueError("Invalid command")
            self.cv.notify_all()

    def active(self, uid):
        with self.cv:
            return not self.closed and self.uid == uid

    def next(self):
        with self.cv:
            # 960 samples of 24 kHz PCM per frame, four frames of real lookahead.
            def limit():
                return (self.offset + self.block + 4) * 1920

            self.cv.wait_for(
                lambda: (
                    self.closed or (self.uid and not self.done and (self.ended or len(self.pcm) >= limit()))
                )
            )
            if self.closed:
                return None
            stop = limit()
            begin = stop - 200 * 1920
            block = bytes(max(0, -begin)) + bytes(self.pcm[max(begin, 0) : stop])
            block = block.ljust(200 * 1920, b"\0")
            offset = self.offset
            total = (len(self.pcm) + 1919) // 1920
            count = min(self.block, total - offset)
            self.offset += count
            self.done = self.ended and self.offset == total
            if self.done:
                self.pcm.clear()
            return self.uid, block, offset, count, self.done


if __name__ == "__main__":
    start()
