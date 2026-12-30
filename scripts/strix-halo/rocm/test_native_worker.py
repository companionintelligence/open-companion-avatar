"""Host tests for the native binary interface without any GPU."""

import io
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import numpy as np

from native_worker import SAMPLES, SIZE, NativeWorker, check_profile


class NativeTests(unittest.TestCase):
    def test_profile(self):
        profile = {
            "native_worker": "program",
            "native_model": "weights",
            "block": 16,
            "steps": 2,
            "side": 512,
            "crop": 78,
            "seed": 71,
            "trim_decode": True,
            "reuse_motion": True,
            "fast_load": False,
            "models": None,
            "portrait": None,
            "reference_cache": None,
        }
        check_profile(SimpleNamespace(**profile))
        for key, value in {
            "block": 8,
            "crop": 88,
            "seed": 99,
            "side": 384,
            "native_worker": None,
            "native_model": None,
            "trim_decode": False,
            "steps": 4,
            "reuse_motion": False,
            "reference_cache": "x",
            "portrait": "file",
            "models": "dir",
            "fast_load": True,
        }.items():
            with self.subTest(key=key), self.assertRaises(ValueError):
                check_profile(SimpleNamespace(**{**profile, key: value}))

    def test_turn_reset_and_lookahead(self):
        model = NativeWorker(Path("unused"), Path("unused"))
        pipe = io.BytesIO()
        model.child = SimpleNamespace(stdin=pipe, stdout=io.BytesIO(bytes(SIZE * 3)))
        pcm = np.arange(SAMPLES, dtype=np.float32) / SAMPLES
        for index in range(3):
            if index == 2:
                model.reset()
            seen = []
            model.infer(pcm, 4, seen.append, lambda rgb, seen=seen: seen.append(rgb.shape))
            self.assertEqual(seen, ["rgb", (16, 512, 512, 3)])
        pipe.seek(0)
        for reset in (1, 0, 1):
            self.assertEqual(pipe.read(1), bytes([reset]))
            normalized = np.frombuffer(pipe.read(4 * SAMPLES), dtype="<f4")
            self.assertAlmostEqual(float(normalized.mean()), 0, places=5)
            self.assertAlmostEqual(float(normalized.var()), 1, places=5)
        self.assertFalse(pipe.read(1))

    def test_rejects_bad_input_and_truncated_frames(self):
        model = NativeWorker(Path("unused"), Path("unused"))
        model.child = SimpleNamespace(stdin=io.BytesIO(), stdout=io.BytesIO(b"truncated"))
        pcm = np.zeros(SAMPLES, dtype=np.float32)
        for audio, look in [(pcm, 3), (pcm[:-1], 4), (pcm + np.nan, 4)]:
            with self.assertRaises(ValueError):
                model.infer(audio, look, lambda _: None)
        self.assertFalse(model.child.stdin.getvalue())
        with self.assertRaises(RuntimeError):
            model.infer(pcm, 4, lambda _: None)
        self.assertEqual(model.child.stdin.getvalue(), b"\x01" + bytes(SAMPLES * 4))

    def test_motion_seed_never_encodes_continue(self):
        for seed in [0, 1, -1, 256]:
            with self.assertRaises(ValueError):
                NativeWorker(Path("unused"), Path("unused"), seed)
        model = NativeWorker(Path("unused"), Path("unused"), 33)
        model.child = SimpleNamespace(stdin=io.BytesIO(), stdout=io.BytesIO(bytes(SIZE)))
        model.infer(np.zeros(SAMPLES, dtype=np.float32), 4, lambda _: None)
        self.assertEqual(model.child.stdin.getvalue()[0], 33)

    def test_watchdog_interrupts_stalled_read_and_write(self):
        for prelude in ("", "sys.stdin.buffer.read(512001); "):
            model = NativeWorker(Path("unused"), Path("unused"))
            model.timeout = 0.2
            model.child = subprocess.Popen(
                [sys.executable, "-c", f"import sys,time; {prelude}time.sleep(8)"],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            )
            try:
                with self.assertRaises((TimeoutError, BrokenPipeError)):
                    model.infer(np.zeros(SAMPLES, dtype=np.float32), 4, lambda _: None)
                self.assertLess(model.child.wait(timeout=1), 0)
            finally:
                model.__exit__()

    def test_no_shared_executables(self):
        with tempfile.TemporaryDirectory() as tmp:
            executable = Path(tmp, "worker")
            executable.touch()
            executable.chmod(stat.S_IRWXU | stat.S_IXOTH)
            with self.assertRaises(PermissionError), NativeWorker(executable, Path(tmp)):
                self.fail("not private")


if __name__ == "__main__":
    unittest.main()
