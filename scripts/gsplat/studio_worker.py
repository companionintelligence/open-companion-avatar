"""Build a Studio portrait or process a local, single-owner job spool."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import re
import secrets
import stat
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert import check
from studio_head import build_head

MiB = 1024 * 1024
FILES = {
    "photo": (("portrait.png", "portrait.jpg"), 16 * MiB),
    "scan": (("scan.ply",), 96 * MiB),
    "lam": (("head.zip",), 32 * MiB),
}
STATES = ("pending", "running", "done", "failed")


def unique(pairs):
    result = dict(pairs)
    check(len(result) == len(pairs), "Duplicate fields in job.json")
    return result


def validate(raw):
    job = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
    check(type(job) is dict and set(job) <= {"version", "name", "source", "consent", "lighting", "neck"},
          "Unexpected fields in job.json")
    check(type(job.get("version")) is int and job["version"] == 1, "Unsupported Studio job version")
    check(job.get("consent") is True, "Confirm permission to process this portrait in Studio")
    check(job.get("source") in FILES, "Expected photo, scan or lam")
    check(isinstance(job.get("name"), str) and re.fullmatch(r"[A-Za-z0-9_-]{1,48}", job["name"]),
          "Expected a simple output name")
    if "neck" in job:
        check(isinstance(job["neck"], str) and re.fullmatch(r"#[0-9a-fA-F]{6}", job["neck"]),
              "Invalid neck color")
    light = job.setdefault("lighting", 0.55)
    check(type(light) in (int, float) and 0 <= light <= 1 and math.isfinite(light), "Invalid lighting value")
    return job


def read_input(folder, filename, bound):
    # Never follow links supplied alongside a job or wait on FIFOs.
    fd = os.open(filename, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=folder)
    with os.fdopen(fd, "rb") as source:
        info = os.fstat(fd)
        check(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and 0 < info.st_size <= bound,
              "Invalid input file or size")
        data = source.read(bound + 1)
        check(len(data) == info.st_size, "Input changed during processing")
        return data


def load(source):
    folder = os.open(source, os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY)
    try:
        job = validate(read_input(folder, "job.json", 4096))
        candidates, bound = FILES[job["source"]]
        chosen = set(candidates).intersection(os.listdir(folder))
        check(len(chosen) == 1, "Place exactly one matching source file alongside job.json")
        name = chosen.pop()
        return job, name, read_input(folder, name, bound)
    finally:
        os.close(folder)


def new_file(path, data):
    with path.open("xb") as target:
        os.fchmod(target.fileno(), 0o600)
        target.write(data)


def private_dir(path):
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    info = path.lstat()
    check(stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid() and not info.st_mode & 0o077,
          "Choose a private queue owned by the current user, mode 0700")


def spool(root):
    private_dir(root)
    for state in STATES:
        private_dir(root / state)


def publish(path, outputs):
    # Sibling rename makes a complete pair visible in one step.
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    check(not path.exists() and not path.is_symlink(), "Choose a new output directory")
    with tempfile.TemporaryDirectory(dir=path.parent, prefix=".stage-") as tmp:
        for name, data in outputs.items():
            new_file(Path(tmp) / name, data)
        os.rename(tmp, path)


def encode(obj):
    return (json.dumps(obj, sort_keys=True, indent=2, allow_nan=False) + "\n").encode("utf-8")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def build(source, dest, backend):
    job, _, data = load(source)
    cloud, face, report = build_head(job, data, backend)
    report.update({
        "version": 1, "source": job["source"], "motionBackend": backend,
        "inputSha256": digest(data), "jobSha256": digest(encode(job)),
        "splatSha256": digest(cloud), "faceSha256": digest(face), "release": "private-preview",
    })
    publish(dest, {job["name"] + ".splat": cloud, job["name"] + ".face": face,
                   "report.json": encode(report)})
    return report


def enqueue(source, queue):
    job, file, data = load(source)
    spool(queue)
    token = secrets.token_hex(16)
    publish(queue / "pending" / token, {"job.json": encode(job), file: data})
    return token


def process_one(queue, backend):
    """Claim a job by renaming, never by trusting a path carried in a request."""
    spool(queue)
    pending = [p for p in (queue / "pending").iterdir() if re.fullmatch("[a-f0-9]{32}", p.name)]
    for path in sorted(pending):
        token = path.name
        active = queue / "running" / token
        try:
            os.rename(path, active)
        except FileNotFoundError:
            continue  # another process claimed it
        try:
            build(active, queue / "done" / token, backend)
            result = "done"
        except Exception:
            # Do not include user-provided names, credentials, decoder exceptions
            # or bytes in persistent service logs. The original source stays local.
            publish(queue / "failed" / token, {
                "report.json": encode({"version": 1, "status": "failed", "backend": backend,
                                       "hint": "Check input format, crop, settings and worker device."})
            })
            result = "failed"
        finally:
            # Only remove the worker's private copy. An interrupted job remains
            # in running/ for manual inspection rather than automatic reprocessing.
            if not active.is_symlink() and active.is_dir():
                for name in ("job.json", "portrait.png", "portrait.jpg", "scan.ply", "head.zip"):
                    (active / name).unlink(missing_ok=True)
                active.rmdir()
        return token, result
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    command = modes.add_parser("build", help="Compile directly to a new local directory")
    command.add_argument("input", type=Path)
    command.add_argument("output", type=Path)
    submit = modes.add_parser("submit", help="Snapshot one authorized job in a private spool")
    submit.add_argument("input", type=Path)
    submit.add_argument("queue", type=Path)
    work = modes.add_parser("work", help="Consume a single-owner queue serially")
    work.add_argument("queue", type=Path)
    work.add_argument("--once", action="store_true", help="Claim at most one job and exit")
    for sub in (command, work):
        sub.add_argument("--backend", choices=["cpu", "cuda"], default="cpu",
                         help="CUDA accelerates procedural motion fields only")
    args = parser.parse_args()
    os.umask(0o077)
    try:
        if args.mode == "submit":
            print(enqueue(args.input, args.queue))
        elif args.mode == "build":
            report = build(args.input, args.output, args.backend)
            print("Private preview ready,", report["points"], "points")
        else:
            if args.backend == "cuda":
                import cupy
                check(cupy.cuda.runtime.getDeviceCount() > 0, "CUDA device required")
            while True:
                result = process_one(args.queue, args.backend)
                if result:
                    print(*result, flush=True)
                if args.once:
                    return int(bool(result and result[1] == "failed"))
                if not result:
                    time.sleep(1)
    except (OSError, ValueError, KeyError, TypeError, ImportError, RuntimeError) as e:
        parser.error("Check private input, output, permissions and backend. Failure class " + type(e).__name__)
    except Exception:
        parser.error("Invalid portrait payload")
    return 0


if __name__ == "__main__":
    sys.exit(main())
