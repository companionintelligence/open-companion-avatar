"""Run the real Godot component and optional sample project without external add-ons."""

import argparse
from pathlib import Path
import shutil
import struct
import subprocess
from tempfile import TemporaryDirectory


ROOT = Path(__file__).resolve().parents[1]
COMPONENT = ROOT / "packages/core/studio-assets/CompanionCloth.gd"


def verify(binary, render, files, example):
    with TemporaryDirectory(prefix="studio-godot-") as temp:
        project = Path(temp)
        (project / "project.godot").write_text(
            'config_version=5\n[application]\nconfig/name="Studio cloth test"\n'
            '[rendering]\nrenderer/rendering_method="gl_compatibility"\n'
        )
        shutil.copy(COMPONENT, project)
        shutil.copy(ROOT / "scripts/verify-godot-cloth.gd", project)
        linked = b'{"buffers":[{"uri":"linked.bin"}]}  '
        (project / "linked.avatar").write_bytes(
            struct.pack("<4sIII4s", b"glTF", 2, 32 + len(linked), len(linked), b"JSON") +
            linked + struct.pack("<I4sI", 4, b"BIN\0", 0)
        )
        display = ["--audio-driver", "Dummy", "--disable-vsync"] if render else ["--headless"]
        result = subprocess.run([
            binary, *display, "--path", str(project), "--quit-after", "240",
            "--script", "res://verify-godot-cloth.gd", "--", *map(str, files)
        ], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=240)
        print(result.stdout, end="")
        if result.returncode or "GODOT CLOTH VERIFIED" not in result.stdout or "ERROR:" in result.stdout:
            raise SystemExit("Godot cloth verification failed")
        if render and "with rendered vertex buffers" not in result.stdout:
            raise SystemExit("Rendered verification requires a working display")
        if example:
            sample = project / "example"
            sample.mkdir()
            names = ["project.godot", "Main.tscn", "Demo.gd"]
            for name in names:
                shutil.copy(ROOT / "scripts/godot-cloth-example" / name, sample)
            shutil.copy(COMPONENT, sample)
            # Use the raw file in exported projects without editor reimport.
            shutil.copy(files[0], sample / "Character.avatar")
            result = subprocess.run([
                binary, *display, "--path", str(sample), "--quit-after", "12"
            ], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=120)
            if result.returncode or "ERROR:" in result.stdout:
                raise SystemExit("Sample scene failed\n" + result.stdout)
            example.mkdir(parents=True)
            for name in [*names, COMPONENT.name, "Character.avatar"]:
                shutil.copy(sample / name, example)
            print(f"Verified example for {files[0].name} in {example}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--godot", default="godot", help="Godot 4.5 executable")
    parser.add_argument("--render", action="store_true", help="Verify live OpenGL buffers using the current display")
    parser.add_argument("--example-dir", type=Path, help="Create a sample project with the first GLB in a new folder")
    parser.add_argument("glbs", type=Path, nargs="+", help="Animated Studio GLBs with fabric enabled")
    args = parser.parse_args()
    verify(args.godot, args.render, [path.resolve(strict=True) for path in args.glbs], args.example_dir)
