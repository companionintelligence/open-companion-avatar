"""Edge-sensitive fitting. Synthetic arrays only, no capture access."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
try:
    import photo_detail as detail
    from photo_detail import np
except ModuleNotFoundError as exc:
    if exc.name not in ("numpy", "cv2"):
        raise
    detail = None


@unittest.skipUnless(detail, "Install NumPy and OpenCV for detail tests")
class DetailTests(unittest.TestCase):
    def setUp(self):
        self.mask = np.ones((3, 5, 1))
        self.mask[:, 2] = 0
        self.color = np.zeros((3, 5, 3))
        self.weight = {"eyes": self.mask * 0.7, "lips": self.mask * 0.2}

    def test_excluded_pixels_never_affect_gradient_or_error(self):
        target = self.color.copy()
        target[:, 2] = 1
        residual = detail.residual(target, self.color, self.mask, self.weight)
        np.testing.assert_array_equal(residual, self.color)
        scores = detail.measure(self.color, target, self.mask)
        self.assertEqual(scores, {"edgeMae": 0.0, "rgbMae": 0.0})
        with self.assertRaisesRegex(ValueError, "Insufficient"):
            detail.measure(self.color, target, self.mask * 0)

    def test_no_wrap_and_symmetric_edge(self):
        target = self.color.copy()
        target[0, 0, 0] = 0.5
        grad = detail.residual(target, self.color, self.mask, self.weight)
        self.assertAlmostEqual(grad[0, 0, 0], 0.04 + 2 * 0.7 * 0.02)
        self.assertAlmostEqual(grad[0, 1, 0], -0.7 * 0.02)
        self.assertAlmostEqual(grad[1, 0, 0], -0.7 * 0.02)
        self.assertEqual(grad[-1].sum(), 0)
        self.assertEqual(grad[:, -1].sum(), 0)
        self.assertAlmostEqual(grad.sum(), 0.04)

    def test_adjacent_regions_do_not_leak_contrast(self):
        ramp = np.zeros((1, 2, 3))
        ramp[:, 0] = 0.02
        left = np.array([[[1.0], [0.0]]])
        areas = {"eyes": left, "lips": 1 - left}
        grad = detail.residual(ramp, np.zeros_like(ramp), np.ones_like(left), areas)
        np.testing.assert_array_equal(grad, ramp)

    def test_any_local_regression_blocks_export(self):
        def frame(error):
            return {
                label: {
                    region: {"rgbMae": value, "edgeMae": value}
                    for region in ("eyes", "lips")
                }
                for label, value in (("priorDetail", 1), ("candidateDetail", error))
            }

        tests = [frame(0.4), frame(0.5)]
        self.assertTrue(detail.review(tests)[1])
        for region in ("eyes", "lips"):
            for metric in ("rgbMae", "edgeMae"):
                tests[1]["candidateDetail"][region][metric] = 1.06
                self.assertFalse(detail.review(tests)[1])
                tests[1]["candidateDetail"][region][metric] = 0.5


if __name__ == "__main__":
    unittest.main()
