import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import check
from library_cold import CK, ColdBundle, kernel_files, mapped, private_kernels


class LibraryGate(unittest.TestCase):
    def test_reject_prepared_and_unisolated_runs_before_spawn(self):
        argv = ["check.py", "halo-staged", "model", "--library-cold", "scratch"]
        for extra, env in [
            (["--prepared"], {}),
            (["--kernel-cold"], {"AMD_COMGR_CACHE_DIR": "/shared"}),
            (["--idle-seconds", "-1"], {}),
            (["--idle-seconds", "301"], {}),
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

    def test_idle_spacing_keeps_first_launch_and_fails_on_single_miss(self):
        with tempfile.TemporaryDirectory() as scratch:
            argv = [
                "check.py",
                "halo-staged",
                "profile",
                "--library-cold",
                scratch,
                "--trials",
                "2",
                "--idle-seconds",
                "4",
                "--require-2s",
            ]
            evidence = {"reset_exact": True, "mae": 1.01, "worst_frame_mae": 1.2}
            events = []

            def probe(*args, **kwargs):
                if "observe" in kwargs:
                    events.append("discovery")
                    return {}
                events.append("trial")
                return {**evidence, "under_2s": events.count("trial") == 2}

            with (
                patch.dict(os.environ, {"LD_PRELOAD": "", "HALO_PREFETCH": "0"}),
                patch.object(sys, "argv", argv),
                patch("check.trial", side_effect=probe),
                patch("check.time.sleep", side_effect=events.append),
                patch("library_cold.ColdBundle"),
                patch("builtins.print") as output,
            ):
                self.assertEqual(check.main(), 1)
            self.assertEqual(events, ["discovery", 4, "trial", 4, "trial"])
            self.assertEqual(output.call_count, 3)
            self.assertIn('"untimed_discovery"', output.call_args_list[0].args[0])
            for call in output.call_args_list[1:]:
                self.assertIn('"idle_before_trial_s": 4', call.args[0])

    def test_private_compiler_cache_rejects_shared_entries(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            scoped = private_kernels(root)
            cache = Path(scoped["XDG_CACHE_HOME"])
            self.assertEqual(cache, root / "cache")
            with self.assertRaisesRegex(ValueError, "Missing compiled"):
                kernel_files(root)
            comgr = cache / "comgr"
            comgr.mkdir(mode=0o700)
            kernel = comgr / ("llvmcache-" + "a" * 64)
            kernel.write_bytes(bytes(128))
            kernel.chmod(0o600)
            self.assertEqual(kernel_files(root), [kernel])
            for folder in (root, cache, comgr):
                folder.chmod(0o755)
                with self.assertRaisesRegex(ValueError, "Unsafe"):
                    kernel_files(root)
                folder.chmod(0o700)
            kernel.chmod(0o644)
            with self.assertRaisesRegex(ValueError, "Unsafe"):
                kernel_files(root)
            kernel.chmod(0o600)
            alias = root / "outside"
            os.link(kernel, alias)
            with self.assertRaisesRegex(ValueError, "Unsafe"):
                kernel_files(root)
            kernel.unlink()
            kernel.symlink_to(alias)
            with self.assertRaisesRegex(ValueError, "Non-private"):
                kernel_files(root)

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
