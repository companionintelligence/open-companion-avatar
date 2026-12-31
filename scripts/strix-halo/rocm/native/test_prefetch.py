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

    def test_order_by_link_preserves_all_spans(self):
        page = mmap.PAGESIZE
        rows = [("a", 0, 2 * page), ("a", page * 2, page), ("b", 0, 1), ("c", 0, 1)]
        seen = {"a": [0, 52, 0], "b": [90], "c": [10]}
        ordered = prefetch.order_by_link(rows, seen)
        self.assertEqual(ordered, [rows[3], rows[0], rows[2], rows[1]])
        self.assertCountEqual(ordered, rows)

    def test_trace_requires_private_torch_and_ck(self):
        self.ck.write_bytes(bytes(2 * mmap.PAGESIZE - 1))
        files = [self.ck]
        for name in ("libtorch_cpu.so", "libtorch_hip.so"):
            path = self.root / name
            path.write_bytes(bytes(2 * mmap.PAGESIZE - 1))
            files.append(path)
        with patch("prefetch.evict"), patch("prefetch.subprocess.Popen") as spawn:
            child = spawn.return_value.__enter__.return_value
            child.poll.return_value = 0
            child.returncode = 0
            with patch("prefetch.page_bits", return_value=b"\1\0"):
                seen = prefetch.trace_link(files, self.base / "halo-staged")
                self.assertTrue(all(table[0] > 0 for table in seen.values()))
                self.assertEqual(spawn.call_args.args[0][1], "--check")
                self.assertNotIn("HALO_PREFETCH", spawn.call_args.kwargs["env"])
            with (
                patch("prefetch.page_bits", side_effect=[b"\1\0", b"\0\0", b"\1\0"]),
                self.assertRaisesRegex(RuntimeError, "Probe did not map"),
            ):
                prefetch.trace_link(files, self.base / "halo-staged")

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
        # The cache probe must reject unsafe or malformed files before reading.
        env.update(HALO_COMGR_PREFETCH="1", XDG_CACHE_HOME=str(self.base))
        comgr = self.base / "comgr"
        comgr.mkdir(mode=0o700)
        self.assertNotEqual(probe(row), 0)
        kernel = comgr / ("llvmcache-" + "a" * 64)
        kernel.write_bytes(bytes(1024))
        kernel.chmod(0o600)
        self.assertEqual(probe(row), 0)
        kernel.chmod(0o644)
        self.assertNotEqual(probe(row), 0)
        kernel.unlink()
        kernel.symlink_to(self.ck)
        self.assertNotEqual(probe(row), 0)
        env.pop("HALO_COMGR_PREFETCH")
        self.ck.rename(self.base / "actual")
        self.ck.symlink_to(self.base / "actual")
        self.assertNotEqual(probe(row), 0)


if __name__ == "__main__":
    unittest.main()
