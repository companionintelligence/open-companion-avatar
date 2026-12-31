"""Measure first real RGB in new processes and detect parity or timing regressions."""

import argparse
import json
import os
import subprocess
import sys
import tempfile
import time
from contextlib import ExitStack
from pathlib import Path
from threading import Timer

import numpy as np

FRAME = 512 * 512 * 3
BLOCK = 16 * FRAME


def trial(
    binary, model, prepared, disk_cold=False, *, observe=None, bundle=None, env=None
):
    pcm = (model / "input.f32").read_bytes()
    expected = np.fromfile(model / "expected.rgb", dtype=np.uint8)
    if len(pcm) != 1024000 or len(expected) != 2 * BLOCK:
        raise ValueError("Need a two-block export fixture")
    argv = [bundle.binary, bundle.model] if bundle else [binary, model]
    if not prepared:
        argv.append("--encode")
    rgb = []
    before = {}
    if disk_cold:
        from disk_cold import cold_profile

        before = cold_profile(binary, model)
    if bundle:
        before = bundle.prepare()
    start = time.monotonic_ns()
    with subprocess.Popen(
        argv,
        env=bundle.env if bundle else env,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
    ) as process:
        timer = Timer(60, process.kill)
        timer.start()
        try:
            for i in (0, 1, 0):
                process.stdin.write(
                    bytes([int(not i)]) + pcm[i * 512000 : (i + 1) * 512000]
                )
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
            if observe is not None or bundle:
                from library_cold import mapped

                paths = mapped(process.pid)
                if bundle:
                    before.update(bundle.verify(paths))
                else:
                    observe.update(paths)
            process.stdin.close()
            if process.stdout.read(1) or process.wait() != 0:
                raise RuntimeError("Unexpected output or process failure")
        finally:
            timer.cancel()
    error = np.frombuffer(rgb[0] + rgb[1], dtype=np.uint8).astype(np.int16) - expected
    mae = float(abs(error).mean())
    return {
        **before,
        "portrait": "latent" if prepared else "encode",
        "first_frame_ms": round(first_ms, 3),
        "first_block_ms": round(block_ms, 3),
        "mae": round(mae, 5),
        "worst_frame_mae": round(
            float(abs(error).reshape(32, FRAME).mean(axis=1).max()), 5
        ),
        "max_difference": int(abs(error).max()),
        "reset_exact": rgb[0] == rgb[2],
        "under_2s": first_ms < 2000,
    }


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("binary", type=Path)
    args.add_argument("model", type=Path)
    args.add_argument("--trials", type=int, default=3)
    args.add_argument(
        "--prepared", action="store_true", help="Use the pre-encoded portrait latent"
    )
    mode = args.add_mutually_exclusive_group()
    mode.add_argument(
        "--library-cold",
        type=Path,
        metavar="SCRATCH",
        help="Linux. Discover libraries, then time verified private copies in SCRATCH",
    )
    mode.add_argument(
        "--disk-cold",
        action="store_true",
        help="Linux only. Evict and verify a private copy of the model and worker files before every trial",
    )
    args.add_argument(
        "--kernel-cold",
        action="store_true",
        help="Also verify cold disk reads of private precompiled COMGR and MIOpen caches",
    )
    args.add_argument(
        "--idle-seconds",
        type=int,
        default=0,
        help="Pause before each library-cold trial to expose first-use overhead after inactivity",
    )
    args.add_argument("--require-2s", action="store_true")
    config = args.parse_args()
    if config.kernel_cold and (
        not config.library_cold or os.getenv("AMD_COMGR_CACHE_DIR")
    ):
        args.error(
            "--kernel-cold requires --library-cold with AMD_COMGR_CACHE_DIR unset"
        )
    if config.idle_seconds and not config.library_cold:
        args.error("--idle-seconds requires --library-cold")
    if not 0 <= config.idle_seconds <= 300:
        args.error("--idle-seconds must be between 0 and 300")
    if config.trials < 1:
        args.error("Use one or more independent trials")
    if config.disk_cold and os.environ.get("HALO_PREFETCH") == "1":
        args.error(
            "Unset HALO_PREFETCH for --disk-cold. Use --library-cold for private libraries."
        )
    if (
        config.require_2s or config.disk_cold or config.library_cold
    ) and config.prepared:
        args.error("The cold gate requires portrait encoding")
    binary = config.binary.absolute()
    with ExitStack() as stack:
        bundle = None
        if config.library_cold:
            if (
                binary.name != "halo-staged"
                or os.getenv("LD_PRELOAD")
                or os.getenv("HALO_PREFETCH") == "1"
            ):
                args.error("Use halo-staged with LD_PRELOAD and HALO_PREFETCH unset")
            from library_cold import ColdBundle, kernel_files, private_kernels

            observed = set()
            # Discovery and copies are untimed. Every timed child re-encodes the portrait.
            scratch = tempfile.TemporaryDirectory(
                dir=config.library_cold, prefix="halo-"
            )
            root = Path(stack.enter_context(scratch)).resolve()
            overrides = private_kernels(root) if config.kernel_cold else {}
            discovery = trial(
                binary,
                config.model,
                False,
                observe=observed,
                env={**os.environ, **overrides},
            )
            print(json.dumps({"untimed_discovery": discovery}), file=sys.stderr)
            bundle = ColdBundle(root, binary, config.model, observed)
            if config.kernel_cold:
                kernels = kernel_files(root)
                bundle.files.extend(kernels)
                bundle.env.update(overrides, HALO_COMGR_PREFETCH="1")
        ok = True
        for _ in range(config.trials):
            if config.idle_seconds:
                # This pause is between launches, before eviction and mincore.
                # Never start the child or read from its private files here.
                time.sleep(config.idle_seconds)
            result = trial(
                binary, config.model, config.prepared, config.disk_cold, bundle=bundle
            )
            if config.library_cold:
                result["idle_before_trial_s"] = config.idle_seconds
            if config.kernel_cold:
                if kernels != kernel_files(root):
                    raise RuntimeError("Compiler cache changed after discovery")
                result["private_kernel_files"] = len(kernels)
            print(json.dumps(result), flush=True)
            ok &= (
                result["reset_exact"]
                and result["mae"] < 2.0
                and result["worst_frame_mae"] < 3.0
            )
            if config.require_2s:
                ok &= result["under_2s"]
        return 0 if ok else 1


if __name__ == "__main__":
    os.umask(0o077)
    raise SystemExit(main())
