"""Measure first real RGB in new processes and detect parity or timing regressions."""

import argparse
import json
import os
import subprocess
import time
from pathlib import Path
from threading import Timer

import numpy as np

FRAME = 512 * 512 * 3
BLOCK = 16 * FRAME


def trial(binary, model, prepared):
    pcm = (model / "input.f32").read_bytes()
    expected = np.fromfile(model / "expected.rgb", dtype=np.uint8)
    if len(pcm) != 1024000 or len(expected) != 2 * BLOCK:
        raise ValueError("Need a two-block export fixture")
    argv = [binary, model]
    if not prepared:
        argv.append("--encode")
    rgb = []
    start = time.monotonic_ns()
    with subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as process:
        timer = Timer(60, process.kill)
        timer.start()
        try:
            for i in (0, 1, 0):
                process.stdin.write(bytes([int(not i)]) + pcm[i * 512000 : (i + 1) * 512000])
                process.stdin.flush()
                first = process.stdout.read(FRAME)
                if not rgb:
                    first_ms = (time.monotonic_ns() - start) / 1e6
                data = first + process.stdout.read(BLOCK - FRAME)
                if len(data) != BLOCK:
                    raise RuntimeError("Missing RGB pixels")
                rgb.append(data)
                if len(rgb) == 1:
                    block_ms = (time.monotonic_ns() - start) / 1e6
            process.stdin.close()
            if process.stdout.read(1) or process.wait() != 0:
                raise RuntimeError("Unexpected output or process failure")
        finally:
            timer.cancel()
    error = np.frombuffer(rgb[0] + rgb[1], dtype=np.uint8).astype(np.int16) - expected
    mae = float(abs(error).mean())
    return {
        "portrait": "latent" if prepared else "encode",
        "first_frame_ms": round(first_ms, 3),
        "first_block_ms": round(block_ms, 3),
        "mae": round(mae, 5),
        "worst_frame_mae": round(float(abs(error).reshape(32, FRAME).mean(axis=1).max()), 5),
        "max_difference": int(abs(error).max()),
        "reset_exact": rgb[0] == rgb[2],
        "under_2s": first_ms < 2000,
    }


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("binary", type=Path)
    args.add_argument("model", type=Path)
    args.add_argument("--trials", type=int, default=3)
    args.add_argument("--prepared", action="store_true", help="Use the pre-encoded portrait latent")
    args.add_argument("--require-2s", action="store_true")
    config = args.parse_args()
    if config.trials < 1:
        args.error("Use one or more independent trials")
    if config.require_2s and config.prepared:
        args.error("The cold gate requires portrait encoding")
    ok = True
    for _ in range(config.trials):
        result = trial(config.binary.absolute(), config.model, config.prepared)
        print(json.dumps(result), flush=True)
        ok &= result["reset_exact"] and result["mae"] < 2.0 and result["worst_frame_mae"] < 3.0
        if config.require_2s:
            ok &= result["under_2s"]
    return 0 if ok else 1


if __name__ == "__main__":
    os.umask(0o077)
    raise SystemExit(main())
