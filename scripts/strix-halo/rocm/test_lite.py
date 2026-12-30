"""CPU regression tests. Run with the renderer Python dependencies, no models."""

import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import torch
from safetensors.torch import load_file, save_file

from lite import Lite, cached_reference


class TestReferenceCache(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name).resolve()
        self.tensor = torch.zeros((128, 4, 16, 16), dtype=torch.bfloat16)
        self.options = {
            "folder": self.folder,
            "identity": "original",
            "portrait": b"static",
            "side": 512,
            "block": 16,
            "steps": 2,
            "seed": 71,
            "crop": 78,
            "dtype": torch.bfloat16,
            "encode": lambda: self.tensor,
        }

    def cache(self, **values):
        return cached_reference(**{**self.options, **values})

    def test_roundtrip_and_invalidation(self):
        self.assertFalse(self.cache()[1])
        result, hit = self.cache(encode=lambda: self.fail("cache missed"))
        self.assertTrue(hit)
        self.assertTrue(torch.equal(result, self.tensor))
        for change in (
            {"seed": 72},
            {"crop": 72},
            {"portrait": b"other"},
            {"identity": "new weights"},
            {"steps": 4},
            {"dtype": torch.float32, "encode": lambda: self.tensor.float()},
        ):
            self.assertFalse(self.cache(**change)[1])
        for path in self.folder.iterdir():
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            self.assertEqual(set(load_file(path)), {"portrait"})

    def test_rejects_shape_dtype_or_nonfinite(self):
        self.cache()
        path = next(self.folder.iterdir())
        for bad in (self.tensor[:1], self.tensor.float(), torch.full_like(self.tensor, float("nan"))):
            save_file({"portrait": bad}, path)
            path.chmod(0o600)
            with self.assertRaises(ValueError):
                self.cache()

    def test_private_directory_and_no_links(self):
        link = self.folder / "alias"
        link.symlink_to(self.folder)
        with self.assertRaises(OSError):
            self.cache(folder=link)
        self.folder.chmod(0o755)
        with self.assertRaises(PermissionError):
            self.cache()
        self.folder.chmod(0o700)
        self.cache()
        path = next(self.folder.glob("*.safetensors"))
        path.rename(self.folder / "tmp")
        path.symlink_to(self.folder / "tmp")
        with self.assertRaises(OSError):
            self.cache()


class TestTemporalContext(unittest.TestCase):
    def setUp(self):
        # Each temporal latent after the initial frame adds eight frames.
        model = self.model = Lite.__new__(Lite)
        model.prepared = torch.zeros(1, 6, 1, 1)
        model.side = 2
        model.seed = 71
        model.select_block(16)
        model.reset()
        model.embed = lambda audio, look: None
        model.denoise = lambda features: self.latents
        model.trim_decode = True
        model.reuse_motion = True
        self.latents = torch.arange(4, dtype=torch.float32).view(1, 4, 1, 1)
        self.seen = []

        def decode(z):
            self.seen.append(z[:, :, 0, 0].tolist()[0])
            frames = 1 + 8 * (z.size(1) - 1)
            x = torch.linspace(-1, 1, steps=frames)
            return x.view(1, 1, frames, 1, 1).expand(1, 3, frames, 2, 2)

        model.vae = SimpleNamespace(decode=decode)

    def test_trim_discards_context_and_carries_independent_motion(self):
        rgb = self.model.infer(None, 4, lambda _: None)
        self.assertEqual(self.seen, [[1, 2, 3]])
        self.assertEqual(rgb.shape, (16, 2, 2, 3))
        self.assertEqual(rgb.dtype, np.uint8)
        self.assertEqual((int(rgb[0, 0, 0, 0]), int(rgb[-1, 0, 0, 0])), (15, 255))
        self.latents.zero_()
        self.assertEqual(self.model.motion.flatten().tolist(), [2, 3])
        self.model.reset()
        self.assertEqual(self.model.motion.flatten().tolist(), [0, 0])

    def test_full_decode_reencodes_only_last_nine_frames(self):
        self.model.trim_decode = self.model.reuse_motion = False
        self.model.vae.encode = lambda x: x
        rgb = self.model.infer(None, 4, lambda _: None)
        self.assertEqual(self.seen, [[0, 1, 2, 3]])
        self.assertEqual(rgb.shape, (16, 2, 2, 3))
        self.assertEqual(self.model.motion.shape, (1, 3, 9, 2, 2))

    def test_closed_turn_skips_motion_update(self):
        self.model.infer(None, 4, lambda _: None, lambda _: False)
        self.assertEqual(self.model.motion.flatten().tolist(), [0, 0])

    def test_block_change_preserves_motion_and_validates_size(self):
        self.model.motion.fill_(3)
        for n in (8, 24, 32, 16):
            self.model.select_block(n)
            self.assertEqual(self.model.reference.shape[1], n // 8 + 2)
            self.assertEqual(self.model.frames, n + 9)
            self.assertEqual(self.model.motion.flatten().tolist(), [3, 3])
        with self.assertRaises(ValueError):
            self.model.select_block(12)
        self.model.prepared = self.model.prepared[:, :4]
        with self.assertRaises(ValueError):
            self.model.select_block(24)


if __name__ == "__main__":
    unittest.main()
