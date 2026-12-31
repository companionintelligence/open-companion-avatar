import tempfile
import unittest
from pathlib import Path

import numpy as np

from pipeline.studio_motion import save_studio_take


class MotionExport(unittest.TestCase):
    def test_one_sample_without_padding_or_object_data(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "one.npy"
            data = np.arange(2 * 22 * 3 * 8, dtype=np.float32).reshape(2, 22, 3, 8)
            data[1, :, :, 6:] = np.nan
            save_studio_take(path, data, [8, 6], 1)
            actual = np.load(path, allow_pickle=False)
            self.assertTrue(actual.flags.c_contiguous)
            np.testing.assert_array_equal(actual, data[1, :, :, :6])
            with self.assertRaises(FileExistsError):
                save_studio_take(path, data, [8, 6])

    def test_rejects_wrong_shape_type_length_or_nonfinite_data_before_writing(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "one.npy"
            xyz = np.zeros((1, 22, 3, 8), dtype=np.float64)
            for batch, lengths in [
                (xyz[:, :21], [8]), (xyz.astype(object), [8]), (xyz, []),
                (xyz, [0]), (xyz, [9]), (xyz + np.inf, [8])
            ]:
                with self.assertRaises(ValueError):
                    save_studio_take(path, batch, lengths)
                self.assertFalse(path.exists())
