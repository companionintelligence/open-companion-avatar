"""Exercise native cloth in a throwaway Unity Editor project, optionally saving prefab packages."""

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
from tempfile import TemporaryDirectory


ROOT = Path(__file__).resolve().parents[1]


def verify_package(path):
    """Verify the exported asset list without installing or extracting the package."""
    with tarfile.open(path, 'r:*') as archive:
        files = [archive.extractfile(item).read().decode('utf-8')
                 for item in archive if item.name.endswith('/pathname')]
    assert any(name.endswith('/Avatar.prefab') for name in files)
    assert any(name.endswith('.anim') for name in files)
    assert any(name.endswith('.controller') for name in files)
    assert any(name.endswith(('.jpg', '.png')) for name in files)
    assert not any(name.endswith(('.cs', '.dll')) for name in files)
    print(f"Verified {len(files)} package entries in {path}", flush=True)


def rigid_attachments(glb):
    """Read only the glTF JSON header to check imported rigid meshes independently."""
    with glb.open('rb') as stream:
        stream.seek(12)
        length = int.from_bytes(stream.read(4), 'little')
        if stream.read(4) != b'JSON' or not 0 < length <= 96 * 1024 * 1024:
            raise ValueError("Expected a Studio GLB with an embedded JSON chunk.")
        doc = json.loads(stream.read(length))
    return sum('mesh' in node and 'skin' not in node for node in doc['nodes'])


def verify(unity, version, glbs, packages):
    # The project contains no third-party packages, importers or application code.
    with TemporaryDirectory(prefix="studio-unity-") as temp:
        project = Path(temp)
        editor = project / "Assets/Editor"
        editor.mkdir(parents=True)
        (project / "ProjectSettings").mkdir()
        (project / "ProjectSettings/ProjectVersion.txt").write_text(f"m_EditorVersion: {version}\n")
        (project / "Packages").mkdir()
        modules = ["animation", "cloth", "physics", "jsonserialize", "imageconversion"]
        (project / "Packages/manifest.json").write_text(json.dumps({
            "dependencies": {f"com.unity.modules.{name}": "1.0.0" for name in modules}
        }))
        shutil.copy(ROOT / "packages/core/studio-assets/CompanionClothImporter.cs", editor)
        shutil.copy(ROOT / "scripts/VerifyUnityCloth.cs", editor)
        for glb in glbs:
            log = project / "verify.log"
            package = packages / (glb.stem + ".unitypackage") if packages else project / "Avatar.unitypackage"
            env = dict(os.environ, COMPANION_TEST_GLB=str(glb),
                       COMPANION_TEST_RIGID=str(rigid_attachments(glb)),
                       COMPANION_TEST_PACKAGE=str(project / "Avatar.unitypackage"))
            print(f"Importing {glb.name} with Unity {version}", flush=True)
            # EnterPlaymode is asynchronous. The test exits after both new clips have run.
            result = subprocess.run([
                str(unity), "-batchmode", "-nographics", "-projectPath", str(project),
                "-executeMethod", "VerifyUnityCloth.Run", "-logFile", str(log)
            ], env=env, timeout=240)
            lines = log.read_text(errors='replace').splitlines()
            for line in lines:
                if line.startswith("CLOTH") or "error CS" in line:
                    print(line, flush=True)
            if result.returncode or "CLOTH VERIFIED" not in lines:
                print("\n".join(line for line in lines if "Exception:" in line or "error CS" in line))
                raise RuntimeError(f"Unity verification failed for {glb.name}, exit {result.returncode}")
            built = project / "Avatar.unitypackage"
            verify_package(built)
            if packages:
                packages.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(built, package)
                print(f"Saved {package}", flush=True)
            built.unlink()


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--unity", required=True, type=Path, help="Path to the installed Unity Editor executable")
    cli.add_argument("--version", help="Unity version if absent from the executable path")
    cli.add_argument("--package-dir", type=Path, help="Save script-free Unity packages in this folder")
    cli.add_argument("glbs", nargs="+", type=Path, help="Animated Studio GLBs with live cloth")
    args = cli.parse_args()
    binary = args.unity.resolve(strict=True)
    match = re.search(r"\d+\.\d+\.\d+[a-z]\d+", str(binary))
    version = args.version or (match.group(0) if match else None)
    if not version:
        cli.error("Specify the installed Editor's version with --version.")
    verify(binary, version, [path.resolve(strict=True) for path in args.glbs], args.package_dir)
