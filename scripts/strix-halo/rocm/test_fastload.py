"""CPU tests for opt-in F32 checkpoint staging. No model downloads or GPU required."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from safetensors.numpy import save_file

import fastload
import slabs


class TestFastLoad(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "model.safetensors"

    def test_bf16_round_to_nearest_even(self):
        values = np.array(
            [0, 0x80000000, 0x3F808000, 0x3F818000, 0xBF808000, 0xBF818000, 0x3F808001, 0x00008001],
            dtype=np.uint32,
        )
        save_file({"a": values.view(np.float32)}, self.path)
        [(shapes, packed)] = slabs.stage(self.path)
        self.assertEqual(shapes, [("a", (8,))])
        self.assertEqual(packed.tolist(), [0, 0x8000, 0x3F80, 0x3F82, 0xBF80, 0xBF82, 0x3F81, 1])

    def test_invalid_values_and_dtypes_fail_closed(self):
        for bad in [np.nan, np.inf, -np.inf, np.finfo(np.float32).max]:
            with self.subTest(value=bad):
                save_file({"a": np.array([bad], np.float32)}, self.path)
                with self.assertRaises(ValueError):
                    slabs.stage(self.path)
        for bad in [np.zeros(3, np.float16), np.zeros(0, np.float32)]:
            save_file({"a": bad}, self.path)
            with self.assertRaises(ValueError):
                slabs.stage(self.path)

    def test_rejects_changed_checkpoint(self):
        save_file({"a": np.zeros(1, np.float32)}, self.path)
        with patch("slabs._identity", side_effect=[1, 2]), self.assertRaises(RuntimeError):
            slabs.stage(self.path)

    def test_vae_mapping_rejects_collisions_and_preserves_original(self):
        self.assertEqual(fastload.rename_vae({"a": 2, "c": 4}, {"a": "b"}), {"b": 2, "c": 4})
        for mapping in [{"a": 1, "b": 2}, {"b": 2, "a": 1}]:
            with self.assertRaises(ValueError):
                fastload.rename_vae(mapping, {"a": "b"})

    def test_both_checkpoints_roundtrip_like_torch(self):
        import torch

        arrays = {
            "a": np.arange(20, dtype=np.float32).reshape(4, 5),
            "b": np.linspace(-9, 9, 127, dtype=np.float32),
        }
        for name in ("Model_Lite", "VAE_LTX"):
            folder = self.path.parent / "SoulX-FlashHead-1_3B" / name
            folder.mkdir(parents=True)
            save_file(arrays, folder / "diffusion_pytorch_model.safetensors")
        for task in fastload.prepare(self.path.parent):
            weights = slabs.load(task.result())
            self.assertEqual(weights.keys(), arrays.keys())
            for key, value in weights.items():
                self.assertTrue(value.is_contiguous())
                self.assertTrue(torch.equal(value, torch.from_numpy(arrays[key]).to(torch.bfloat16)))


if __name__ == "__main__":
    unittest.main()
