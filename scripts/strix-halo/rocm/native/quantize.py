"""Offline, optional grouped weight quantization of trusted local --stripped exports."""

import argparse
import os
import shutil
import struct
import tempfile
from pathlib import Path

import numpy as np

BLOCK = 64
GROUP = np.dtype([("scale", "<f4"), ("values", "i1", BLOCK)])


def quantize_file(source, target, width, tail=0, skip=0):
    """Compress floating-point regions. Preserve the final partial group and any index bytes."""
    size = source.stat().st_size
    if width not in (2, 4) or not 0 <= tail < size or (size - tail) % width:
        raise ValueError("Expected contiguous BF16 or FP32 weights")
    count = (size - tail) // (BLOCK * width)
    if not count or not 0 <= skip <= count * BLOCK:
        raise ValueError("Invalid group count")
    data = np.memmap(
        source, mode="r", dtype="<u2" if width == 2 else "<f4", shape=(count, BLOCK)
    )
    with target.open("xb") as out:
        out.write(struct.pack("<4Q", size, width, count, size - count * BLOCK * width))
        for i in range(0, count, 32768):
            x = data[i : i + 32768]
            x = (x.astype("<u4") << 16).view("<f4") if width == 2 else x.copy()
            if skip > i * BLOCK:
                x.reshape(-1)[: skip - i * BLOCK] = 0
            if not np.isfinite(x).all():
                raise ValueError("Nonfinite weight")
            scale = np.abs(x).max(axis=1) / 127
            scale[scale == 0] = 1.0
            packed = np.empty(len(x), dtype=GROUP)
            packed["scale"] = scale
            packed["values"] = np.rint(x / scale[:, None])
            packed.tofile(out)
        with source.open("rb") as original:
            original.seek(count * BLOCK * width)
            out.write(original.read())


def convert(source, output):
    if os.path.lexists(output):
        raise FileExistsError("Choose a new private output directory")
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        target = Path(tmp) / "profile"
        target.mkdir(mode=0o700)
        for name in ("audio", "encoder", "decoder", "dit"):
            for ext in (".pt", ".tsv"):
                shutil.copyfile(source / (name + ext), target / (name + ext))
            original = source / (name + ".raw")
            rows = [
                line.split()
                for line in (target / (name + ".tsv")).read_text().splitlines()
            ]
            if name == "audio":
                # Wav2Vec leaves the training-only mask embedding uninitialized.
                # It is unused at inference. Do not quantize indeterminate bytes.
                if (
                    not rows
                    or rows[0] != ["audio.masked_spec_embed", "f32", "0", "768"]
                    or rows[-1]
                    != ["indices", "i64", str(original.stat().st_size - 1000), "125"]
                    or any(r[1] != "f32" for r in rows[:-1])
                ):
                    raise ValueError("Unexpected audio graph")
                quantize_file(
                    original, target / "audio.q8", width=4, tail=1000, skip=768
                )
            else:
                if not rows or any(r[1] != "bf16" for r in rows):
                    raise ValueError("Expected BF16 model")
                quantize_file(original, target / (name + ".q8"), width=2)
        for file in ("portrait.rgb", "reference.bf16", "input.f32", "expected.rgb"):
            shutil.copyfile(source / file, target / file)
        target.rename(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    convert(args.source, args.output)


if __name__ == "__main__":
    main()
