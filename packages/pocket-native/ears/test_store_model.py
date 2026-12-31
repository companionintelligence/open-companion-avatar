"""Set VOSK_MODEL_ZIP to exercise the real, private pack without downloading files."""
import os
from pathlib import Path
import shutil
import tempfile
import unittest
from zipfile import ZIP_STORED, ZipFile

from store_model import STORED, digest, pack


class ModelPack(unittest.TestCase):
    def test_unknown_model_cannot_replace_previous_output(self):
        with tempfile.TemporaryDirectory() as scratch:
            folder = Path(scratch)
            previous = folder / 'en.voskpack'
            previous.write_bytes(b'prior')
            source = folder / 'unexpected.zip'
            source.write_bytes(b'wrong model')
            with self.assertRaisesRegex(ValueError, 'Unverified'):
                pack(source, folder)
            self.assertEqual(previous.read_bytes(), b'prior')

    @unittest.skipUnless(os.environ.get('VOSK_MODEL_ZIP'), 'provide pinned model')
    def test_stores_same_files_and_replaces_only_known_prior_staging(self):
        source = Path(os.environ['VOSK_MODEL_ZIP'])
        with tempfile.TemporaryDirectory() as scratch:
            folder = Path(scratch)
            old = folder / 'en.zip'
            old.write_bytes(b'not ours')
            with self.assertRaisesRegex(ValueError, 'dedicated'):
                pack(source, folder)
            self.assertEqual(old.read_bytes(), b'not ours')
            shutil.copyfile(source, old)
            with self.assertRaisesRegex(ValueError, 'dedicated'):
                pack(old, folder)
            pack(source, folder)
            self.assertFalse(old.exists())
            output = folder / 'en.voskpack'
            self.assertEqual(digest(output), STORED)
            with ZipFile(source) as original, ZipFile(output) as current:
                names = sorted(name for name in original.namelist() if not name.endswith('/'))
                self.assertEqual(current.namelist(), names)
                self.assertEqual(len(names), 14)
                for name in names:
                    self.assertEqual(current.getinfo(name).compress_type, ZIP_STORED)
                    self.assertEqual(current.read(name), original.read(name))


if __name__ == '__main__':
    unittest.main()
