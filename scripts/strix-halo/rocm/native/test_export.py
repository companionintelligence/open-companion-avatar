"""CPU-only exporter tests with small local tensors and no external models."""

import tempfile
import unittest
import wave
import zipfile
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import torch
from PIL import Image

# isort: split
import export_model as export


class Tiny(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.projection = torch.nn.Linear(3, 5)
        self.register_buffer("offset", torch.arange(5).bfloat16())
        self.register_buffer("order", torch.tensor([1, 3, 2]))

    def forward(self, x):
        return (self.projection(x) + self.offset).index_select(1, self.order)


class TestExport(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)

    def test_wav_duration_channel_and_overlap(self):
        path = self.root / "test.wav"
        for channels, size in [(2, 36), (1, 31), (1, 36)]:
            with wave.open(str(path), "wb") as source:
                source.setparams((channels, 2, 16000, 0, "NONE", "NONE"))
                source.writeframes(np.arange(size * 640 * channels, dtype="<i2").tobytes())
            if channels != 1 or size < 36:
                with self.assertRaises(ValueError):
                    export.audio_windows(path)
        (first, second), inputs = export.audio_windows(path)
        self.assertEqual(inputs.shape, (2, 128000))
        self.assertEqual(inputs.dtype, np.float32)
        np.testing.assert_array_equal(first[16 * 640 :], second[: -16 * 640])
        self.assertFalse(first[: 180 * 640].any())
        np.testing.assert_allclose(inputs.mean(axis=1), 0, atol=1e-6)
        variance = np.stack([first, second]).var(axis=1)
        np.testing.assert_allclose(inputs.std(axis=1), np.sqrt(variance / (variance + 1e-7)), atol=1e-6)

    def test_reference_rgb_and_default_fixture(self):
        path = self.root / "example.png"
        Image.new("RGBA", (42, 50), (16, 45, 70, 128)).save(path)
        rgb = export.portrait_pixels(path)
        self.assertEqual(rgb.shape, (512, 512, 3))
        self.assertTrue(np.all(rgb == [16, 45, 70]))
        np.testing.assert_array_equal(export.audio_windows()[1], export.audio_windows()[1])

    def test_audio_windows_select_lookahead_and_skip_initial_hidden_state(self):
        features = torch.arange(200).view(1, 200, 1).expand(1, 200, 768).float()
        output = SimpleNamespace(hidden_states=[-features, *([features] * 12)])
        model = export.Audio(lambda x, **kw: output)
        context = model(torch.zeros(128000))
        self.assertEqual(context.shape, (1, 25, 5, 12, 768))
        self.assertEqual(context.dtype, torch.bfloat16)
        self.assertEqual(context[0, 0, :, 0, 0].tolist(), [169, 170, 171, 172, 173])
        self.assertEqual(context[0, -1, :, -1, -1].tolist(), [193, 194, 195, 196, 197])

    @torch.inference_mode()
    def test_saved_layouts_restore_all_dtypes_and_nested_names(self):
        inputs = torch.randn(4, 3)
        for layout in (None, "packed", "stripped"):
            with self.subTest(layout=layout):
                path = self.root / f"{layout}.pt"
                model = Tiny().eval()
                expected = model(inputs)
                export.trace(path, model, (inputs,), layout)
                loaded = torch.jit.load(str(path))
                if layout == "packed":
                    with zipfile.ZipFile(path) as archive:
                        self.assertEqual(sum("/data/" in key for key in archive.namelist()), 3)
                if layout == "stripped":
                    rows = path.with_suffix(".tsv").read_text().splitlines()
                    self.assertEqual(len(rows), 4)
                    self.assertTrue(all(int(row.split()[2]) % 256 == 0 for row in rows))
                    export.restore_state(loaded, path)
                torch.testing.assert_close(loaded(inputs), expected, atol=0, rtol=0)

    @torch.inference_mode()
    def test_truncated_sidecar_fails_closed(self):
        path = self.root / "invalid.pt"
        export.trace(path, Tiny(), (torch.zeros(2, 3),), "stripped")
        raw = path.with_suffix(".raw")
        raw.write_bytes(raw.read_bytes()[:-1])
        with self.assertRaises(ValueError):
            export.restore_state(torch.jit.load(str(path)), path)


if __name__ == "__main__":
    unittest.main()
