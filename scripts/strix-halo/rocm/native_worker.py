"""Private binary interface to the fixed-shape HIP worker. No torch in this process."""

import os
import stat
import subprocess
import threading
from contextlib import suppress

SAMPLES = 128000
SHAPE = (16, 512, 512, 3)
SIZE = 16 * 512 * 512 * 3


def check_profile(args):
    if not (args.native_worker and args.native_model):
        raise ValueError("Specify both --native-worker and --native-model")
    if (
        (args.block, args.steps, args.side, args.crop, args.seed) != (16, 2, 512, 78, 71)
        or not (args.trim_decode and args.reuse_motion)
        or args.fast_load
        or args.models
        or args.portrait
        or args.reference_cache
    ):
        raise ValueError("Native export requires its fixed profile and embedded reference")


class NativeWorker:
    def __init__(self, program, model, motion_seed=None):
        if motion_seed is not None and not 2 <= motion_seed <= 255:
            raise ValueError("Use motion seeds from 2 to 255")
        self.timeout = 90.0  # includes the first load and HIP initialization
        self.start_byte = motion_seed or 1
        self.program = program.absolute()
        self.model = model.absolute()
        self.reset()

    def reset(self):
        self.begin = True

    def __enter__(self):
        info = self.program.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise PermissionError("Expected a private, owner-only executable")
        env = os.environ.copy()
        # The staged loader starts disk reads before opening CK itself.
        if env.get("HALO_STAGED") != "1" and (ck := env.get("HALO_CK_LIBRARY")):
            # Register optional composable kernels before the first HIP call.
            env["LD_PRELOAD"] = ck
        self.child = subprocess.Popen(
            [self.program, self.model], stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=env
        )
        return self

    def __exit__(self, *unused):
        with suppress(BrokenPipeError):
            self.child.stdin.close()
        self.child.stdout.close()
        try:
            self.child.wait(timeout=3)
        except subprocess.TimeoutExpired:
            self.child.kill()
            self.child.wait()

    def infer(self, audio, look, clock, publish=None):
        import numpy as np

        if look != 4 or audio.shape != (SAMPLES,) or not np.isfinite(audio).all():
            raise ValueError("Expected eight seconds of finite mono audio and four frames of lookahead")
        pcm = ((audio - audio.mean()) / np.sqrt(audio.var() + 1e-7)).astype("<f4")
        # A blocked pipe survives a turn cancellation. Terminate only our
        # own stuck process so the supervisor can provide a fresh renderer.
        # Never replay the original speech. An ordinary reset stays warm.
        child = self.child
        expired = threading.Event()

        def abort():
            expired.set()
            child.kill()

        timer = threading.Timer(self.timeout, abort)
        timer.daemon = True
        timer.start()
        try:
            child.stdin.write(bytes([self.start_byte if self.begin else 0]))
            child.stdin.write(pcm.tobytes())
            child.stdin.flush()
            pixels = child.stdout.read(SIZE)
        finally:
            timer.cancel()
            timer.join()
        if expired.is_set():
            raise TimeoutError("Native renderer stalled")
        self.timeout = 4.0
        if len(pixels) != SIZE:
            raise RuntimeError("Native renderer returned a partial RGB block")
        self.begin = False
        rgb = np.frombuffer(pixels, dtype=np.uint8).reshape(SHAPE)
        clock("rgb")
        if publish:
            publish(rgb)
        return rgb
