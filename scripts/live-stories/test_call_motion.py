"""CPU contract tests. Set CALL_MARA_MODELS for the pinned model smoke test."""
import os
import tempfile
import unittest
from pathlib import Path

import numpy as np

import call_motion as m


class MotionTests(unittest.TestCase):
    def test_reject_bad_payloads_and_unpinned_graphs(self):
        for raw in ("!", m.pack(np.zeros(3)), "//////////8="):
            with self.assertRaises(ValueError):
                m.unpack(raw, 2)
        with tempfile.TemporaryDirectory() as directory:
            name = "mouth.data"
            (Path(directory) / name).write_bytes(b"unknown")
            with self.assertRaisesRegex(ValueError, "Unexpected Pocket"):
                m.checked(Path(directory), name)

    def test_temporal_windows_do_not_pad_future_predictions(self):
        frames = np.arange(1, 6).reshape(-1, 1)
        ahead = m.taps(frames, 2, True)
        self.assertEqual(ahead[:, 0].tolist(), [[0, 1, 3], [0, 2, 4], [1, 3, 5]])
        past = m.taps(frames, 2, False)
        self.assertEqual(past[:, 0].tolist(), [[0, 0, 1], [0, 0, 2], [0, 1, 3], [0, 2, 4], [1, 3, 5]])

    @unittest.skipUnless(os.getenv("CALL_MARA_MODELS"), "Needs the opt-in Pocket files")
    def test_real_windows_are_finite_and_share_no_state_across_jobs(self):
        predict = m.planner(os.environ["CALL_MARA_MODELS"])
        req = {"kp": m.pack(np.zeros(m.KEYPOINTS)), "cond": m.pack(np.zeros(m.POSE)),
               "sound": m.pack(np.zeros(m.SAMPLES))}
        idle = predict(req)
        wave = np.sin(np.arange(m.SAMPLES) * .07) * .18
        active = predict({**req, "sound": m.pack(wave)})
        self.assertEqual(idle, predict(req))
        for key, size in [("lips", 660), ("motion", 21200)]:
            first = m.unpack(idle[key], size)
            second = m.unpack(active[key], size)
            self.assertFalse(np.allclose(first, second))


if __name__ == "__main__":
    unittest.main()
