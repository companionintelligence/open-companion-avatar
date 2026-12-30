import mmap
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from shutil import copyfile
from unittest.mock import patch

import prefetch


class Profile(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
        self.root = self.base / "lib"
        self.root.mkdir(mode=0o700)
        self.ck = self.root / prefetch.CK
        self.ck.write_bytes(bytes(8191))
        self.ck.chmod(0o600)

    def test_ranges_coalesce_bound_and_sort(self):
        page = mmap.PAGESIZE
        self.assertEqual(
            list(prefetch.ranges(b"\1\0\1", 3 * page - 1)), [(0, 3 * page - 1)]
        )
        self.assertEqual(
            list(prefetch.ranges(b"\1" * 513, 2 * prefetch.MIB + 1)),
            [(0, prefetch.MIB), (prefetch.MIB, prefetch.MIB), (2 * prefetch.MIB, 1)],
        )
        with patch.object(prefetch, "page_bits", return_value=b"\1\1"):
            self.assertEqual(prefetch.plan([self.ck]), [(self.ck.name, 0, 8191)])

    def test_disk_gate_rejects_prefetch_before_spawn(self):
        result = subprocess.run(
            [
                sys.executable,
                "-B",
                Path(__file__).with_name("check.py"),
                "worker",
                "model",
                "--disk-cold",
            ],
            env=dict(os.environ, HALO_PREFETCH="1"),
            capture_output=True,
            check=False,
            timeout=10,
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn(b"Unset HALO_PREFETCH", result.stderr)

    def test_reject_shared_roots_and_files(self):
        self.assertEqual(prefetch.private_libraries(self.root), [self.ck])
        self.root.chmod(0o755)
        with self.assertRaises(ValueError):
            prefetch.private_libraries(self.root)
        self.root.chmod(0o700)
        self.ck.chmod(0o644)
        with self.assertRaises(ValueError):
            prefetch.private_libraries(self.root)
        self.ck.chmod(0o600)
        os.link(self.ck, self.base / "alias")
        with self.assertRaises(ValueError):
            prefetch.private_libraries(self.root)

    @unittest.skipUnless(
        os.getenv("HALO_STAGED_TEST_BINARY"), "Optional Linux staged binary"
    )
    def test_worker_probe(self):
        binary = self.base / "halo-staged"
        copyfile(os.environ["HALO_STAGED_TEST_BINARY"], binary)
        binary.chmod(0o700)
        plan = self.base / "prefetch.tsv"
        env = dict(os.environ, HALO_PREFETCH="1", HALO_CK_LIBRARY=str(self.ck))

        def probe(row):
            plan.write_text(row)
            plan.chmod(0o600)
            return subprocess.run(
                [binary, "--check-prefetch"],
                check=False,
                capture_output=True,
                env=env,
                timeout=10,
            ).returncode

        row = f"{self.ck.name} 0 8191\n"
        self.assertEqual(probe(row), 0)
        for bad in [
            "",
            "../" + row,
            row + "junk",
            row * 4097,
            self.ck.name + " 8191 1",
            self.ck.name + " 0 1048577",
        ]:
            self.assertNotEqual(probe(bad), 0)
        self.ck.rename(self.base / "actual")
        self.ck.symlink_to(self.base / "actual")
        self.assertNotEqual(probe(row), 0)


if __name__ == "__main__":
    unittest.main()
