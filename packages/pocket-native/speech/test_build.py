"""Offline pack checks. The optional FLITE_TARBALL fixture exercises the real source list."""
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import build


class SpeechBuild(unittest.TestCase):
    def test_wrong_source_rejected_before_extraction(self):
        with tempfile.TemporaryDirectory() as scratch:
            output = Path(scratch) / "artifacts"
            archive = Path(scratch) / "input.tar.gz"
            archive.write_bytes(b"not the pinned Flite archive")
            with patch.object(build.subprocess, "run") as run:
                with self.assertRaises(ValueError):
                    build.build(archive, output, ["iphoneos"], 1)
                run.assert_not_called()
            self.assertFalse(output.exists())

    @unittest.skipUnless(os.environ.get("FLITE_TARBALL"), "set FLITE_TARBALL to inspect the pinned source")
    def test_only_local_english_voices_and_notices(self):
        def inspect(src, target, sdk, jobs):
            units = build.sources(src)
            self.assertTrue(all(unit.is_file() for unit in units))
            names = {unit.name for unit in units}
            self.assertTrue({"cmu_us_slt.c", "cmu_us_rms.c", "pocket_speech.c", "au_none.c"} <= names)
            self.assertFalse({"cmu_us_awb.c", "auserver.c", "auclient.c"} & names)
            for filename, notice in build.NOTICES.items():
                self.assertEqual((src / filename).read_bytes(), (target / notice).read_bytes())

        with tempfile.TemporaryDirectory() as scratch, patch.object(build, "compile_sdk", side_effect=inspect) as compile_one:
            build.build(Path(os.environ["FLITE_TARBALL"]), Path(scratch), ["iphoneos"], 1)
            compile_one.assert_called_once()


if __name__ == "__main__":
    unittest.main()
