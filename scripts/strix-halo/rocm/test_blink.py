"""Synthetic, CPU-only checks. No weights, portrait or video required."""

import unittest

import numpy as np

from blink import BlinkGuard


def face(closed=False, dx=0, dy=0):
    frame = np.full((512, 512, 3), 142, dtype=np.uint8)
    frame[200:245, 245 + dx : 251 + dx] = 185
    for x in (217 + dx, 287 + dx):
        frame[199 + dy : 205 + dy, x - 19 : x + 19] = 140 if closed else 68
        y = (227 if closed else 221) + dy
        frame[y - 1 : y + 2, x - 16 : x + 16] = 109 if closed else 55
    return frame


class BlinkTest(unittest.TestCase):
    def setUp(self):
        self.guard = BlinkGuard()
        self.clean = face()
        self.damaged = face(closed=True)

    def calibrate(self):
        for _ in range(2):
            self.assertIs(self.guard.process(self.clean), self.clean)

    def test_no_repair_without_open_eyes_or_outside_profile(self):
        self.assertIs(self.guard.process(self.damaged), self.damaged)
        self.calibrate()
        for image in (np.zeros_like(self.clean), self.clean[:384], self.clean.astype(np.float32)):
            self.assertIs(self.guard.process(image), image)

    def test_repair_tracks_both_lids_and_leaves_mouth_and_input_intact(self):
        self.calibrate()
        for dx, dy in ((0, 0), (-7, -4), (-3, 6)):
            raw = face(closed=True, dx=dx, dy=dy)
            snapshot = raw.copy()
            fixed = self.guard.process(raw)
            np.testing.assert_array_equal(raw, snapshot)
            self.assertEqual(fixed.shape, raw.shape)
            self.assertEqual(fixed.dtype, raw.dtype)
            np.testing.assert_array_equal(fixed[250:], raw[250:])
            np.testing.assert_array_equal(fixed[:, :160], raw[:, :160])
            np.testing.assert_array_equal(fixed[:, 336:], raw[:, 336:])
            for x in (217 + dx, 287 + dx):
                y = 227 + dy
                self.assertLess(fixed[y, x, 0], raw[y, x, 0])
                self.assertLess(fixed[202 + dy, x, 0], raw[202 + dy, x, 0])
                self.assertEqual(fixed[y - 6, x, 0], raw[y - 6, x, 0])
        self.assertIs(self.guard.process(self.clean), self.clean)

    def test_missing_bilateral_evidence_is_ignored(self):
        self.calibrate()
        image = self.damaged.copy()
        image[:, 260:] = self.clean[:, 260:]
        self.assertIs(self.guard.process(image), image)
        blank = np.full_like(image, 130)
        self.assertIs(self.guard.process(blank), blank)

    def test_brow_history_expires_and_cannot_cross_turns(self):
        self.calibrate()
        for _ in range(21):
            fixed = self.guard.process(self.damaged)
        np.testing.assert_array_equal(fixed[:210], self.damaged[:210])
        self.calibrate()
        self.guard.reset()
        self.assertIs(self.guard.process(self.damaged), self.damaged)
        self.assertIs(self.guard.process(self.clean), self.clean)
        fixed = self.guard.process(self.damaged)
        np.testing.assert_array_equal(fixed[:210], self.damaged[:210])


if __name__ == "__main__":
    unittest.main()
