import os
import struct
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from disk_cold import evict
from quantize import BLOCK, GROUP, convert, quantize_file


class StagedFiles(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.source = self.root / "input.raw"
        self.packed = self.root / "output.q8"

    def test_f32_error_bound_indices_and_partial_group(self):
        rng = np.random.default_rng(123)
        values = rng.normal(size=3 * BLOCK + 4).astype("<f4")
        values[:BLOCK] = 0
        indices = np.arange(125, dtype="<i8").tobytes()
        self.source.write_bytes(values.tobytes() + indices)
        quantize_file(self.source, self.packed, 4, tail=len(indices))
        contents = self.packed.read_bytes()
        length = values.nbytes + len(indices)
        self.assertEqual(struct.unpack("<4Q", contents[:32]), (length, 4, 3, 1016))
        self.assertEqual(contents[-1016:], values[-4:].tobytes() + indices)
        self.assert_blocks(contents, values[:-4])

    def test_bf16_error_bound(self):
        data = np.linspace(-1, 1, BLOCK * 4, dtype="<f4")
        raw = (data.view("<u4") >> 16).astype("<u2")
        self.source.write_bytes(raw.tobytes())
        quantize_file(self.source, self.packed, 2)
        contents = self.packed.read_bytes()
        self.assertEqual(struct.unpack("<4Q", contents[:32]), (raw.nbytes, 2, 4, 0))
        self.assert_blocks(contents, (raw.astype("<u4") << 16).view("<f4"))

    def assert_blocks(self, contents, values):
        packed = np.frombuffer(
            contents, dtype=GROUP, offset=32, count=values.size // BLOCK
        )
        scale = packed["scale"][:, None]
        self.assertTrue((scale > 0).all())
        error = np.abs(packed["values"] * scale - values.reshape(-1, BLOCK))
        self.assertTrue((error <= 0.5001 * scale).all())

    def test_skip_only_training_input(self):
        values = np.ones((13, BLOCK), dtype="<f4")
        values[:12] = np.nan
        self.source.write_bytes(values.tobytes())
        quantize_file(self.source, self.packed, 4, skip=768)
        groups = np.fromfile(self.packed, dtype=GROUP, offset=32)
        self.assertFalse(groups[:12]["values"].any())
        self.assertTrue((groups[12]["values"] == 127).all())
        with self.assertRaisesRegex(ValueError, "Nonfinite"):
            quantize_file(self.source, self.root / "bad.q8", 4, skip=704)

    def test_reject_malformed_graph_before_publish(self):
        (self.root / "audio.pt").write_bytes(b"x")
        (self.root / "audio.raw").write_bytes(bytes(512))
        (self.root / "audio.tsv").write_text("unknown f32 0 128\n")
        with self.assertRaisesRegex(ValueError, "audio graph"):
            convert(self.root, self.packed)
        self.assertFalse(self.packed.exists())

    def test_reject_bad_shape_and_existing_output(self):
        self.source.write_bytes(bytes(255))
        for width in (2, 4, 8):
            with self.assertRaises(ValueError):
                quantize_file(self.source, self.packed, width)
        with self.assertRaises(FileExistsError):
            convert(self.root, self.source)

    def test_no_evict_shared_files(self):
        self.source.write_bytes(bytes(4096))
        self.source.chmod(0o644)
        with self.assertRaises(ValueError):
            evict([self.source])
        self.source.chmod(0o600)
        self.packed.symlink_to(self.source)
        with self.assertRaises(ValueError):
            evict([self.packed])
        os.link(self.source, self.root / "alias")
        with self.assertRaises(ValueError):
            evict([self.source])

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux page cache only")
    def test_evict_and_verify(self):
        import mmap

        # Linux /tmp can be tmpfs, where file pages cannot be dropped. Use
        # the working filesystem and fail if it cannot prove a disk cold load.
        with tempfile.TemporaryDirectory(dir=Path.cwd()) as tmp:
            source = Path(tmp) / "page-test"
            source.write_bytes(bytes(mmap.PAGESIZE + 1))
            source.chmod(0o600)
            self.assertEqual(evict([source]), {"pages": 2, "resident": 0})


if __name__ == "__main__":
    unittest.main()
