"""Fresh-process timing tests. No models, GPU or third-party packages required."""

import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from cold_profile import ColdProfile


class TestColdProfile(unittest.TestCase):
    def test_strict_gate_includes_process_launch_and_rejects_cached_or_small_runs(self):
        for duration in (1_999_999_999, 2_000_000_000, 2_000_000_001):
            with (
                self.subTest(duration=duration),
                patch("cold_profile.clock_ns", side_effect=[100_000_010, 500_000_010, duration + 10]),
            ):
                profile = ColdProfile(10)
                profile.mark("python")
                profile.mark("models")
                profile.mark("rgb")
                report = profile.report(512, 16, False)
                self.assertEqual(report["uncached_512_pass"], duration < 2_000_000_000)
                self.assertAlmostEqual(sum(report["stages_ms"].values()), duration / 1e6)
                self.assertEqual(report["stages_ms"]["python"], 100)
                self.assertFalse(profile.report(512, 16, True)["uncached_512_pass"])
                self.assertFalse(profile.report(384, 16, False)["uncached_512_pass"])

    def test_first_generated_block_is_required_and_final(self):
        profile = ColdProfile(0)
        with self.assertRaises(ValueError):
            profile.report(512, 16, False)
        profile.mark("rgb")
        with self.assertRaises(ValueError):
            profile.mark("encode")

    def test_launcher_preserves_arguments_and_failure_status(self):
        with tempfile.TemporaryDirectory() as tmp:
            script = Path(tmp) / "launch.py"
            script.write_text(
                "from cold_profile import ColdProfile\n"
                "import sys\n"
                "profile = ColdProfile.launch()\n"
                "print(list(profile.stages), sys.argv[1:])\n"
                "sys.exit(9)\n"
            )
            env = dict(os.environ, PYTHONPATH=str(Path(__file__).resolve().parent))
            child = subprocess.run(
                [sys.executable, str(script), "two words"],
                check=False,
                capture_output=True,
                text=True,
                env=env,
                timeout=10,
            )
            self.assertEqual(child.returncode, 9, child.stderr)
            self.assertEqual(child.stdout.strip(), "['python'] ['two words']")


if __name__ == "__main__":
    unittest.main()
