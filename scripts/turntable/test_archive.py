"""Archive handling must preserve previous work and keep raw footage outside Git."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

import build


class ArchiveTest(unittest.TestCase):
    def test_headless_fit_does_not_invoke_exporters(self):
        with tempfile.TemporaryDirectory() as root:
            folder = Path(root) / "result"
            with patch("sys.argv", [
                "build.py", "private.zip", str(folder), "--fit-only",
                "--gnm-source", "/models/source", "--gnm-python", "/venv/bin/python",
                "--steps", "2000", "--focal-px", "25000",
            ]), patch("shutil.which", side_effect=lambda cmd: cmd != "node"), \
                    patch.object(build, "extract") as extract, patch("subprocess.run") as run, \
                    patch("os.umask"), patch("builtins.print"):
                build.main()
            extract.assert_called_once_with(Path("private.zip"), folder.resolve())
            run.assert_called_once()
            args = run.call_args.args[0]
            self.assertEqual(args[2], build.HERE / "prepare.py")
            self.assertEqual(args[3], folder.resolve())
            for key, value in (("--gnm-python", "/venv/bin/python"), ("--focal-px", "25000.0"), ("--steps", "2000")):
                self.assertEqual(args[args.index(key) + 1], value)

    def test_fail_closed(self):
        with tempfile.TemporaryDirectory() as root:
            base = Path(root)
            alias = base / 'alias'
            alias.symlink_to(build.HERE, target_is_directory=True)
            for blocked in (base, alias/'private', build.HERE/'private'):
                with self.assertRaises(ValueError):
                    build.output_folder(blocked)
            for name in ('../face.mp4', 'face.json', 'body.mp4.bak'):
                with ZipFile(base/'job.zip', 'w') as archive:
                    for path in ('job.json', 'body.webm', name):
                        archive.writestr(path, b'123')
                with self.assertRaises(ValueError):
                    build.extract(base/'job.zip', base/'private')
                self.assertFalse((base/'private').exists())

    def test_local_exact_file_names(self):
        with tempfile.TemporaryDirectory() as root:
            base = Path(root)
            names = ('job.json', 'body.webm', 'face.mov')
            with ZipFile(base/'job.zip', 'w') as archive:
                for name in names:
                    archive.writestr(name, b'abc')
            out = build.output_folder(base/'private')
            build.extract(base/'job.zip', out)
            self.assertEqual({path.name for path in out.iterdir()}, set(names))
            with self.assertRaises(FileExistsError):
                build.extract(base/'job.zip', out)
