#!/usr/bin/env python3
"""Build local arm64 speech archives from an offline, pinned Flite source tarball."""
import argparse
import concurrent.futures
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile


HERE = Path(__file__).resolve().parent
SOURCE_SHA = "ab1555fe5adc3f99f1d4a1a0eb1596d329fd6d74f1464a0097c81f53c0cf9e5c"
TRIPLES = {
    "iphonesimulator": "arm64-apple-ios15.0-simulator",
    "iphoneos": "arm64-apple-ios15.0",
    "xrsimulator": "arm64-apple-xros1.0-simulator",
    "xros": "arm64-apple-xros1.0",
    "macosx": "arm64-apple-macos12",
    "arm64-v8a": "aarch64-linux-android26",
}
NOTICES = {"COPYING": "FLITE-LICENSE", "ACKNOWLEDGEMENTS": "FLITE-ACKNOWLEDGEMENTS"}


def sources(src):
    """Use only the core and the two US voices. Read source lists without running configure."""
    result = [HERE / "pocket_speech.c"]
    modules = sorted((src / "src").glob("*/Makefile"))
    modules.extend(src / "lang" / name / "Makefile" for name in ("cmulex", "usenglish", "cmu_us_slt", "cmu_us_rms"))
    for module in modules:
        folder = module.parent
        if folder.name == "audio":
            # No sound driver, daemon or client. The application owns playback.
            names = ["audio.c", "au_streaming.c", "au_none.c"]
        else:
            rules = module.read_text().replace("\\\n", " ")
            source_list = re.search(r"^SRCS\s*=\s*(.*)", rules, re.M)[1]
            names = source_list.replace("$(VOXNAME)", folder.name[-3:]).split()
        if folder.name == "utils":
            names.extend(["cst_mmap_none.c", "cst_file_stdio.c"])
        result.extend(folder / name for name in names)
    if len({p.stem for p in result}) != len(result):
        raise ValueError("Duplicate object names")
    return result


def compile_sdk(src, output, sdk, jobs):
    def xcrun(*args):
        return subprocess.check_output(["xcrun", "--sdk", sdk, *args], text=True).strip()

    android = sdk == "arm64-v8a"
    if android:
        ndk = Path(os.environ["ANDROID_NDK_HOME"])
        candidates = list((ndk / "toolchains/llvm/prebuilt").glob("*/bin/llvm-ar"))
        if len(candidates) != 1:
            raise ValueError("Set ANDROID_NDK_HOME to an Android NDK r27+ installation")
        tools = candidates[0].parent
        target = [tools / "clang", "-target", TRIPLES[sdk], "-fPIC", "-D__BIONIC_NO_PAGE_SIZE_MACRO"]
    else:
        target = [xcrun("--find", "clang"), "-isysroot", xcrun("--show-sdk-path"), "-target", TRIPLES[sdk]]
    flags = [
        *target,
        "-O2", "-std=gnu11", "-DCST_AUDIO_NONE", "-DCST_NO_SOCKETS", "-fvisibility=hidden",
        "-Wno-deprecated-declarations", "-Wno-deprecated-non-prototype",
        "-I", src / "include", "-I", src / "lang/usenglish", "-I", src / "lang/cmulex",
    ]
    destination = output / sdk
    destination.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination) as scratch:
        work = Path(scratch)

        def compile_one(unit):
            obj = work / (unit.stem + ".o")
            subprocess.run([*flags, "-c", unit, "-o", obj], check=True)
            return obj

        with concurrent.futures.ThreadPoolExecutor(max_workers=jobs) as pool:
            objects = list(pool.map(compile_one, sources(src)))
        archive = work / "libpocket_speech.a"
        if android:
            subprocess.run([tools / "llvm-ar", "rcs", archive, *objects], check=True)
        else:
            subprocess.run([xcrun("--find", "libtool"), "-static", "-o", archive, *objects], check=True)
        smoke = work / "smoke"
        link = ["-lm", "-Wl,-z,max-page-size=16384", "-Wl,-z,common-page-size=16384"] if android else []
        subprocess.run([*flags, HERE / "smoke.c", archive, *link, "-o", smoke], check=True)
        if android:
            headers = subprocess.check_output([tools / "llvm-readelf", "-lW", smoke], text=True)
            align = [int(line.split()[-1], 16) for line in headers.splitlines() if line.strip().startswith("LOAD ")]
            if not align or min(align) < 16384:
                raise ValueError("Android smoke program has segments smaller than 16 KiB")
        for artifact in (archive, smoke):
            artifact.replace(destination / artifact.name)
    print(f"Built {destination / archive.name}", flush=True)


def build(archive, output, sdks, jobs):
    data = archive.read_bytes()
    if hashlib.sha256(data).hexdigest() != SOURCE_SHA:
        raise ValueError("Expected flite_2.2.orig.tar.gz from Debian")
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output) as scratch:
        # Extract the verified bytes, even if the input path changes during the build.
        subprocess.run(["tar", "-xzf", "-", "-C", scratch], input=data, check=True)
        src = Path(scratch) / "flite-2.2"
        for source, name in NOTICES.items():
            shutil.copyfile(src / source, output / name)
        for sdk in sdks:
            compile_sdk(src, output, sdk, jobs)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("sdks", nargs="+", choices=TRIPLES)
    parser.add_argument("--jobs", type=int, default=4)
    args = parser.parse_args()
    build(args.archive.resolve(), args.output.resolve(), args.sdks, args.jobs)
