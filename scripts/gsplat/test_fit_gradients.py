"""Compare native opacity, color and scale derivatives with finite differences."""

import ctypes as c
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

COMPILER = os.environ.get("CXX", "c++")


@unittest.skipUnless(shutil.which(COMPILER) and os.name == "posix", "needs POSIX C++17")
class FootprintGradients(unittest.TestCase):
    def test_shared_scale(self):
        self.check_kernel(
            [],
            [2.3, 2.42, 2.4, 0.33, 2.8, 2.53, 1.88, 3.2, -0.28, 2.3],
            [0.75, 0.33, 0.43, 0.7, 0.02, 0.44, 0.78, 0.4, 0.67, -0.02],
        )

    def test_independent_scales(self):
        self.check_kernel(
            ["-DAXIS_FIT"],
            [
                2.3, 2.42, 1.65, 0.26, 0.25, 0.13, 1.8, -0.18,
                2.53, 1.88, 1.86, -0.14, 0.33, -0.12, 1.68, 0.29,
            ],
            [
                0.75, 0.33, 0.43, 0.7, 0.02, 0.035, -0.03,
                0.44, 0.78, 0.4, 0.67, -0.02, -0.013, 0.033,
            ],
        )

    def check_kernel(self, flags, splats, attributes):
        # Two overlapping points, both away from the support cutoff, so the
        # objective has a smooth derivative on the whole 5 by 5 pixel grid.
        with tempfile.TemporaryDirectory() as tmp:
            lib = Path(tmp, "fit.so")
            subprocess.run(
                [
                    COMPILER, "-O3", "-std=c++17", "-fPIC", *flags,
                    "-dynamiclib" if sys.platform == "darwin" else "-shared",
                    str(Path(__file__).with_name("fit_john.cc")), "-o", str(lib),
                ], check=True,
            )
            native = c.CDLL(str(lib))
            self.assertEqual(native.attributes_per_splat() * 2, len(attributes))
            native.raster.argtypes = [c.c_int, c.c_int] + [c.c_void_p] * 7
            order = (c.c_int32 * 2)(1, 0)
            geometry = (c.c_float * len(splats))(*splats)
            bg = (c.c_float * 3)(0.04, 0.08, 0.21)
            target = (c.c_float * 75)(*([0.09] * 75))

            def loss(params):
                grad = (c.c_float * len(params))()
                attrs = (c.c_float * len(params))(*params)
                rgb = (c.c_float * 75)()
                native.raster(5, 2, order, geometry, attrs, bg, rgb, target, grad)
                return 0.5 * sum((a - b) ** 2 for a, b in zip(rgb, target)), grad

            _, grad = loss(attributes)
            for i, analytic in enumerate(grad):
                negative, positive = attributes.copy(), attributes.copy()
                negative[i] -= 0.001
                positive[i] += 0.001
                numeric = (loss(positive)[0] - loss(negative)[0]) / 0.002
                self.assertAlmostEqual(
                    analytic, numeric, delta=0.00025, msg=f"attribute {i}"
                )


if __name__ == "__main__":
    unittest.main()
