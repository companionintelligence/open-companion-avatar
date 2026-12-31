import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import check
from library_cold import CK, ColdBundle, mapped


class LibraryGate(unittest.TestCase):
    def test_reject_prepared_and_unisolated_runs_before_spawn(self):
        argv = ["check.py", "halo-staged", "model", "--library-cold", "scratch"]
        for extra, env in [
            (["--prepared"], {}),
            (["--disk-cold"], {}),
            ([], {"HALO_PREFETCH": "1"}),
            ([], {"LD_PRELOAD": "lib.so"}),
        ]:
            with (
                self.subTest(extra=extra, env=env),
                patch.dict(os.environ, env),
                patch.object(sys, "argv", argv + extra),
                patch("sys.stderr"),
                patch("check.trial") as worker,
                self.assertRaises(SystemExit) as error,
            ):
                check.main()
            self.assertEqual(error.exception.code, 2)
            worker.assert_not_called()

    def test_live_maps_filter(self):
        rows = """a-b r-xp 11 00:88 2 /tmp/libtorch_cpu.so
a-c r--p 22 00:88 2 /tmp/libtorch_cpu.so
c-d r--p 00 00:88 3 /tmp/libkernel.so.hsaco
d-e r--p 00 00:88 4 /tmp/input.f32
e-f rw-p 00 00:00 0 [stack]"""
        with patch.object(Path, "read_text", return_value=rows):
            self.assertEqual(mapped(10), {Path("/tmp/libtorch_cpu.so")})

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux private copies")
    def test_copy_scope_and_mapping(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            scratch = root / "scratch"
            scratch.mkdir()
            lib = root / "torch" / "lib"
            lib.mkdir(parents=True)
            observed = {
                lib / name for name in (CK, "libtorch_cpu.so", "libtorch_hip.so")
            }
            for path in observed:
                path.write_bytes(b"library")
            for file in (
                "halo-staged",
                "halo-engine.so",
                "prefetch.tsv",
                "portrait.rgb",
            ):
                (root / file).write_bytes(b"fake")
            for prefix in ("audio", "dit", "decoder", "encoder"):
                for suffix in (".q8", ".pt", ".tsv"):
                    (root / (prefix + suffix)).write_bytes(b"weights")
            with patch("library_cold.aliases", return_value=set()):
                bundle = ColdBundle(scratch, root / "halo-staged", root, observed)
            with patch("library_cold.evict") as evict:
                bundle.prepare()
            files = evict.call_args.args[0]
            self.assertEqual(len(files), 19)
            self.assertTrue(
                all(scratch in p.parents and p.stat().st_nlink == 1 for p in files)
            )
            paths = bundle.libs | {bundle.engine}
            self.assertEqual(bundle.verify(paths), {"verified_libraries": 3})
            for bad in [
                paths - {bundle.engine},
                paths - {next(iter(bundle.libs))},
                paths | observed,
                paths | {Path("/tmp/libtorch_cpu.so")},
            ]:
                with self.assertRaisesRegex(RuntimeError, "mapping"):
                    bundle.verify(bad)


if __name__ == "__main__":
    unittest.main()
