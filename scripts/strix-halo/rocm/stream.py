"""One private JSONL client. The audio input here is synthesized speech only."""

import base64
import io
import json
import os
import sys
import threading
import time
from collections import deque
from contextlib import ExitStack
from pathlib import Path
from queue import Queue

ENCODE_WINDOW = 4


# Keep third-party progress reports out of the protocol.
def start():
    wire = os.fdopen(os.dup(1), "wb", buffering=0)
    os.dup2(2, 1)
    os.umask(0o077)
    os.environ.update(HF_HUB_OFFLINE="1", TOKENIZERS_PARALLELISM="false")
    import argparse

    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--fast-load", action="store_true", help="Stage F32 safetensors during imports")
    cli.add_argument("--native-worker", type=Path)
    cli.add_argument("--native-model", type=Path)
    cli.add_argument("--motion-seed", type=int, help="Override native motion noise only (2-255)")
    cli.add_argument("--models", type=Path)
    cli.add_argument("--portrait", type=Path)
    cli.add_argument("--reference-cache", type=Path)
    cli.add_argument("--side", type=int, choices=(320, 352, 384, 416, 448, 512), default=384)
    cli.add_argument("--block", type=int, choices=(8, 16, 24, 32), default=16)
    cli.add_argument("--steps", type=int, choices=(2, 4), default=2)
    cli.add_argument("--crop", type=int, default=78)
    cli.add_argument("--seed", type=int, default=71)
    cli.add_argument("--jpeg-quality", type=int, default=74)
    cli.add_argument(
        "--detail",
        action="store_true",
        help="Apply moderate edge contrast before JPEG encoding",
    )
    cli.add_argument(
        "--blink-guard",
        action="store_true",
        help="Restore eyelid detail for the calibrated 512 portrait",
    )
    cli.add_argument(
        "--timings",
        action="store_true",
        help="Report only block durations and frame counts on stderr",
    )
    cli.add_argument("--trim-decode", action="store_true")
    cli.add_argument("--reuse-motion", action="store_true")
    cli.add_argument("--fused-rope", action="store_true")
    args = cli.parse_args()
    guard = None
    if args.blink_guard:
        if args.side != 512 or args.crop != 78:
            cli.error("Blink guard requires a calibrated 512 portrait at 78 percent crop")
        from blink import BlinkGuard

        guard = BlinkGuard()
    if not 50 <= args.jpeg_quality <= 95:
        cli.error("Expected JPEG quality between 50 and 95")
    if not 60 <= args.crop <= 100:
        cli.error("Expected a crop percentage of 60 to 100")

    def send(**packet):
        data = memoryview(json.dumps(packet, separators=(",", ":")).encode() + b"\n")
        while data:
            data = data[wire.write(data) :]

    with ExitStack() as resources:
        if args.native_worker or args.native_model:
            from native_worker import NativeWorker, check_profile

            try:
                check_profile(args)
            except ValueError as exc:
                cli.error(str(exc))
            model = resources.enter_context(
                NativeWorker(args.native_worker, args.native_model, args.motion_seed)
            )
        else:
            if args.motion_seed is not None:
                cli.error("--motion-seed requires the native worker")
            if not (args.models and args.portrait):
                cli.error("Expected --models and --portrait for the Python worker")
            pending = None
            if args.fast_load:
                from fastload import prepare

                pending = prepare(args.models)
            import torch

            from lite import Lite, gpu

            gpu()
            torch.set_num_threads(4)
            torch.backends.cuda.enable_flash_sdp(False)
            torch.backends.cuda.enable_mem_efficient_sdp(False)
            torch.backends.cuda.allow_fp16_bf16_reduction_math_sdp(True)
            resources.enter_context(torch.inference_mode())
            model = Lite(
                args.models,
                torch.bfloat16,
                cpu_audio=False,
                pending=pending,
                reuse_motion=args.reuse_motion,
                fused_rope=args.fused_rope,
                trim_decode=args.trim_decode,
                reference_cache=args.reference_cache,
            )
            model.prepare(args.portrait, args.side, args.block, args.steps, args.seed, args.crop)
            if args.reference_cache:
                print(
                    "Reference cache",
                    "hit" if model.reference_cache_hit else "miss",
                    file=sys.stderr,
                    flush=True,
                )
        import numpy as np
        import soxr

        # Run the exact shape once before marking the worker available.
        initial = model.infer(np.zeros(128000, dtype=np.float32), 4, lambda _: None)

        def encode(frame, quality):
            return jpeg(frame, quality, args.detail)

        send(event="warm", jpeg=encode(initial[0], args.jpeg_quality))
        queue = Turns(args.block)
        # Keep JPEG and pipe writes off the GPU launch thread. Only one
        # pending block can wait behind the current encoder, even on a slow link.
        pool = None
        if args.native_worker and args.detail:
            # The native runtime publishes all 16 frames together. Overlap
            # Pillow's unsharp masks while keeping the encoder queue short.
            from concurrent.futures import ThreadPoolExecutor

            pool = resources.enter_context(ThreadPoolExecutor(max_workers=ENCODE_WINDOW))
        frames = FrameWriter(queue, send, args.jpeg_quality, encode, guard, pool=pool)
        threading.Thread(target=frames.run, daemon=True).start()
        reader = threading.Thread(target=queue.read, args=(sys.stdin.buffer,), daemon=True)
        reader.start()
        previous = None
        while job := queue.next():
            uid, data, offset, count, final = job
            if uid != previous:
                model.reset()
                previous = uid
            if count:
                before = time.monotonic()
                wave = np.frombuffer(data, dtype="<i2").astype(np.float32) / 32768
                audio = soxr.resample(wave, 24000, 16000)

                def publish(rgb, uid=uid, count=count, offset=offset, final=final):
                    if queue.active(uid):
                        frames.put(uid, offset, rgb[:count])
                    return not final and queue.active(uid)

                model.infer(audio, 4, lambda _: None, publish)
                if args.timings:
                    elapsed = round((time.monotonic() - before) * 1000, 2)
                    print(
                        json.dumps({"offset": offset, "frames": count, "renderMs": elapsed}),
                        file=sys.stderr,
                    )
            if final and queue.active(uid):
                frames.put(uid, offset + count, None)


def jpeg(rgb, quality=74, detail=False):
    from PIL import Image

    buf = io.BytesIO()
    image = Image.fromarray(rgb)
    if detail:
        from PIL import ImageFilter

        # Reinforce existing edges around lips, lashes and hair without
        # accentuating small changes in otherwise flat skin between frames.
        image = image.filter(ImageFilter.UnsharpMask(radius=1.2, percent=54, threshold=4))
    image.save(buf, format="JPEG", quality=quality)
    return base64.b64encode(buf.getvalue()).decode("ascii")


class FrameWriter:
    """FIFO for complete RGB blocks. End follows the last actual image."""

    def __init__(self, turns, send, quality, encode=jpeg, guard=None, *, pool=None):
        self.turns = turns
        self.send = send
        self.quality = quality
        self.encode = encode
        self.guard = guard
        self.pool = pool
        self.pending = Queue(maxsize=1)

    def put(self, uid, offset, frames):
        self.pending.put((uid, offset, frames))

    def write(self, uid, offset, frames):
        if frames is None:
            if self.turns.active(uid):
                self.send(event="end", id=uid, frames=offset)
            return

        def emit(seq, payload):
            if self.turns.active(uid):
                self.send(event="frame", id=uid, seq=seq, pts_ms=40 * seq, jpeg=payload)

        jobs = deque()
        try:
            for seq, frame in enumerate(frames, offset):
                if not self.turns.active(uid):
                    return
                if self.guard is not None:
                    # Only the writer owns the state. A queue flush never carries
                    # the preceding speaker's eyelids into the next answer.
                    if seq == 0:
                        self.guard.reset()
                    frame = self.guard.process(frame)
                if self.pool is None:
                    emit(seq, self.encode(frame, self.quality))
                    continue
                # Never submit a whole block. Wait for the oldest JPEG,
                # even if a later one is ready first. Only this thread sends.
                jobs.append((seq, self.pool.submit(self.encode, frame, self.quality)))
                if len(jobs) == ENCODE_WINDOW:
                    index, task = jobs.popleft()
                    emit(index, task.result())
            while jobs and self.turns.active(uid):
                index, task = jobs.popleft()
                emit(index, task.result())
        finally:
            for _, task in jobs:
                task.cancel()

    def run(self):
        try:
            while True:
                self.write(*self.pending.get())
        finally:
            # The parent detects EOF, releases the voice turn and can restart
            # the failed process. A dead consumer must never wedge inference.
            os._exit(1)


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
