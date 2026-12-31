#!/usr/bin/env python3
"""Build an Avatar Studio turntable archive locally into a new private folder."""
import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from zipfile import BadZipFile, ZIP_STORED, ZipFile

HERE = Path(__file__).resolve().parent
LIMIT = 96 * 1024 * 1024
FRAME_LIMIT = 4 * 1024 * 1024


def extract(archive, folder):
    if not archive.is_file() or archive.stat().st_size > LIMIT * 2 + FRAME_LIMIT + 65536:
        raise ValueError("Choose the private ZIP exported by Avatar Studio.")
    with ZipFile(archive) as source:
        entries = source.infolist()
        names = sorted(entry.filename for entry in entries)
        if names[2:] not in (["job.json"], ["front.jpg", "job.json"]) or not all(
            re.fullmatch(kind + r"\.(mp4|mov|webm)", name)
            for kind, name in zip(("body", "face"), names)
        ):
            raise ValueError("Expected a body clip, face clip, optional front.jpg and job.json.")
        for entry in entries:
            cap = {"job.json": 8192, "front.jpg": FRAME_LIMIT}.get(entry.filename, LIMIT)
            if (entry.compress_type != ZIP_STORED or not 0 < entry.file_size <= cap
                    or entry.compress_size != entry.file_size or entry.flag_bits & 1):
                raise ValueError("Use the original Studio ZIP without recompressing it.")
        folder.mkdir(mode=0o700, exist_ok=False)
        for entry in entries:
            with source.open(entry) as stream, (folder / entry.filename).open("xb") as target:
                shutil.copyfileobj(stream, target, 1024 * 1024)


def output_folder(path):
    folder = path.resolve()
    if HERE.parents[1] in folder.parents:
        raise ValueError("Use a private output folder outside the Git checkout.")
    if folder.exists() or path.is_symlink():
        raise ValueError("Choose a new output folder.")
    return folder


def build(args):
    folder = output_folder(args.output)
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise ValueError("Install FFmpeg with ffprobe first.")
    if not args.fit_only and not shutil.which("node"):
        raise ValueError("Install Node.js to export the avatar or use --fit-only.")
    extract(args.archive, folder)
    cmd = [sys.executable, "-B", HERE / "prepare.py", folder]
    options = []
    for key in ("gnm_source", "gnm_python", "gnm_model", "focal_px", "steps"):
        value = getattr(args, key)
        if value is not None:
            options.extend(["--" + key.replace("_", "-"), str(value)])
    subprocess.run(cmd + options, check=True)
    if args.fit_only:
        print("Private fit ready for export", folder / "fit/fit.json", flush=True)
        return
    formats = [flag for enabled, flag in ((args.fbx, "--fbx"), (args.usdz, "--usdz")) if enabled]
    subprocess.run(["node", HERE.parent / "turnexport/export.mjs", folder, *formats], check=True)
    subprocess.run(["node", HERE.parent / "turnexport/check.mjs", folder], check=True)
    model = folder / "export/avatar.glb"
    print("Preview in Studio", model, flush=True)
    if not args.skip_views:
        renders = folder / "renders"
        subprocess.run(["node", HERE / "views.mjs", model, renders], check=True)
        subprocess.run(cmd + ["--renders", renders], check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path, help="New folder outside the repository")
    parser.add_argument("--fbx", action="store_true", help="Also export FBX using Blender")
    parser.add_argument("--usdz", action="store_true", help="Also export USDZ using Blender")
    parser.add_argument("--skip-views", action="store_true", help="Skip the Playwright render comparison")
    parser.add_argument("--fit-only", action="store_true", help="Stop after fitting on a headless Python worker")
    fit = parser.add_mutually_exclusive_group()
    fit.add_argument("--gnm-source", type=Path)
    fit.add_argument("--gnm-model", type=Path)
    parser.add_argument("--gnm-python", type=Path)
    parser.add_argument("--steps", type=int)
    parser.add_argument("--focal-px", type=float)
    args = parser.parse_args()
    if args.fit_only and (args.fbx or args.usdz or args.skip_views):
        parser.error("Use export options on the workstation after --fit-only.")
    if bool(args.gnm_source) != bool(args.gnm_python):
        parser.error("Supply --gnm-source and --gnm-python together.")
    if (args.steps is not None or args.focal_px is not None) and not args.gnm_source:
        parser.error("Steps and focal length require the multiview fitter.")
    os.umask(0o077)
    try:
        build(args)
    except (ValueError, BadZipFile, OSError, subprocess.SubprocessError) as error:
        parser.exit(1, f"Build failed. {error}\n")


if __name__ == "__main__":
    main()
