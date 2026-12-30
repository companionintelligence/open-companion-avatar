"""Private binary interface to the fixed-shape HIP worker. No torch in this process."""

import os
import stat
import subprocess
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
        if ck := env.get("HALO_CK_LIBRARY"):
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
        self.child.stdin.write(bytes([self.start_byte if self.begin else 0]))
        self.child.stdin.write(pcm.tobytes())
        self.child.stdin.flush()
        pixels = self.child.stdout.read(SIZE)
        if len(pixels) != SIZE:
            raise RuntimeError("Native renderer returned a partial RGB block")
        self.begin = False
        rgb = np.frombuffer(pixels, dtype=np.uint8).reshape(SHAPE)
        clock("rgb")
        if publish:
            publish(rgb)
        return rgb
