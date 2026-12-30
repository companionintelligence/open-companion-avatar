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

    def test_reopening_one_lid_does_not_trigger_another_closure(self):
        self.calibrate()
        self.guard.process(self.damaged)
        self.assertTrue(self.guard.active)
        reopening = self.damaged.copy()
        reopening[223:225, 201:233] = 92
        self.assertIs(self.guard.process(reopening), reopening)
        self.assertFalse(self.guard.active)

    def test_intact_high_contrast_lashes_are_not_washout(self):
        self.calibrate()
        frame = self.damaged.copy()
        for x in (217, 287):
            frame[226:229, x - 16 : x + 16] = 86
        self.assertIs(self.guard.process(frame), frame)

    def test_ambiguous_dip_needs_consecutive_evidence_without_holding_frames(self):
        self.calibrate()
        dip = self.damaged.copy()
        for x, shade in ((217, 98), (287, 62)):
            dip[212:240, x - 17 : x + 17] = shade + 24
            dip[226:229, x - 16 : x + 16] = shade
        self.assertIs(self.guard.process(dip), dip)
        self.assertFalse(self.guard.active)
        self.assertIs(self.guard.process(self.clean), self.clean)
        self.assertIs(self.guard.process(dip), dip)
        self.assertIsNot(self.guard.process(dip), dip)
        self.assertTrue(self.guard.active)
        self.guard.reset()
        self.calibrate()
        self.assertIs(self.guard.process(dip), dip)

    def test_subpixel_motion_is_smoothed_only_for_contiguous_repairs(self):
        def tilt(direction):
            frame = self.damaged.copy()
            for x, step in ((217, direction), (287, -direction)):
                frame[224:231, x - 16 : x + 16] = 142
                frame[226 + step : 229 + step, x - 16 : x + 16] = 120
                frame[227 + step, x - 16 : x + 16] = 109
            return frame

        self.calibrate()
        first = self.guard.process(tilt(-1)).astype(np.int16)
        shifted = tilt(1)
        smooth = self.guard.process(shifted)
        self.guard.reset()
        self.calibrate()
        fresh = self.guard.process(shifted)
        self.assertGreater(abs(first - smooth).sum(), 0)
        self.assertLess(abs(first - smooth).sum(), abs(first - fresh).sum())
        self.guard.process(tilt(-1))
        self.assertIs(self.guard.process(self.clean), self.clean)
        np.testing.assert_array_equal(self.guard.process(shifted), fresh)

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

    @staticmethod
    def noise(visible=False):
        # Alternating decoder residual on a key-lit pair. The darker sample
        # retains an iris, so its texture can be cleaned without a blink.
        image = face(closed=True)
        y, x = np.indices((43, 39))
        residual = 3 * (2 * ((y + x) % 2) - 1)
        for cx, tone in zip((217, 287), (93, 73) if visible else (109, 86)):
            band = np.full((43, 39), tone + 20)
            band[19:22] = tone
            image[207:250, cx - 19 : cx + 20] = (band + residual)[:, :, None]
        return image

    def test_deblock_requires_calibration_and_keeps_visible_eye_open(self):
        image = self.noise(visible=True)
        self.assertIs(self.guard.process(image), image)
        self.calibrate()
        source = image.copy()
        output = self.guard.process(image)
        self.assertFalse(self.guard.active)
        np.testing.assert_array_equal(image, source)
        np.testing.assert_array_equal(output[250:], source[250:])

        def residual(frame, cx):
            crop = frame[217:236, cx - 10 : cx + 10, 1].astype(np.float32)
            return np.diff(np.diff(crop, axis=0), axis=1).std()

        for cx in (217, 287):
            self.assertLess(residual(output, cx), residual(source, cx) * 0.35)
        # Sustained open eyes must not enter the blink phase.
        np.testing.assert_array_equal(output, self.guard.process(image))

    def test_washed_lash_tracks_a_short_blink_and_releases(self):
        self.calibrate()
        source = self.noise()
        frames = [self.guard.process(source) for _ in range(9)]

        def lash_y(frame, x):
            # Track the reinforced lash against the existing dark ridge.
            roi = np.s_[216:232, x - 7 : x + 7, 1]
            delta = source[roi].astype(np.float32) - frame[roi]
            return delta.mean(1).argmax()

        for x in (217, 287):
            self.assertGreater(lash_y(frames[3], x), lash_y(frames[0], x))
            self.assertLess(lash_y(frames[-1], x), lash_y(frames[3], x))
        self.assertIs(self.guard.process(self.clean), self.clean)
        self.assertFalse(self.guard.active)
        np.testing.assert_array_equal(frames[0], self.guard.process(source))
        self.guard.reset()
        self.assertIs(self.guard.process(source), source)

    def test_one_noisy_eye_does_not_close_the_other(self):
        self.calibrate()
        single = self.noise()
        single[:, 265:] = self.clean[:, 265:]
        self.assertIs(self.guard.process(single), single)
        self.assertFalse(self.guard.active)

    def test_faint_reopening_lash_does_not_restart_a_blink(self):
        self.calibrate()
        damaged = self.noise()
        weak = damaged.copy()
        # Flatten the ridge above each eye while retaining lower contrast.
        for x in (217, 287):
            weak[220:226, x - 19 : x + 20] -= 16

        self.guard.process(weak)
        self.assertFalse(self.guard.active)
        for _ in range(4):
            self.guard.process(damaged)
        self.guard.process(weak)
        self.assertTrue(self.guard.active)
        self.assertIs(self.guard.process(self.clean), self.clean)
        self.assertFalse(self.guard.active)
        self.guard.process(weak)
        self.assertFalse(self.guard.active)

    def test_periodic_grid_can_be_removed_without_a_lash_repair(self):
        self.calibrate()
        y, x = np.indices((64, 144))
        grid = np.rint(8 * np.sin((y * 4 + x) * np.pi / 4)).astype(np.int16)
        for dy in (0, -8):
            # Include the top edge of the lash search window.
            image = face(dy=dy)
            image[186:250, 176:320] = image[186:250, 176:320] + grid[:, :, None]
            original = image.copy()
            clean = self.guard.process(image)
            self.assertFalse(self.guard.active)
            np.testing.assert_array_equal(original, image)
            np.testing.assert_array_equal(image[250:], clean[250:])
            for cx in (217, 287):
                roi = np.s_[210 + dy : 231 + dy, cx - 10 : cx + 10, 1]
                before = image[roi].astype(np.float32)
                after = clean[roi].astype(np.float32)
                self.assertLess(np.diff(np.diff(after, axis=1), axis=0).std(), 2)
                self.assertGreater(np.ptp(after.mean(1)), np.ptp(before.mean(1)) * 0.85)

    def test_unrelated_fine_detail_is_not_a_repeating_grid(self):
        self.calibrate()
        image = face()
        detail = np.random.default_rng(92).integers(-5, 6, (64, 144, 1))
        image[186:250, 176:320] = image[186:250, 176:320] + detail
        self.assertIs(self.guard.process(image), image)


if __name__ == "__main__":
    unittest.main()
