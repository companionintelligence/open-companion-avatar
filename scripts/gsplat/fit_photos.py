"""Offline color refinement for calibrated, consented images of the same John rig."""

import argparse
import json
import math
import os
import re
import struct
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import fit_john as fit
import photo_detail as detail
from fit_john import cv2, np

MODEL = "67f139025896bd1cf111b8f4f23d1757bb707603c593e975bb3d500a347ec993"
RIG = "d86c2d637183d47b8bf0edcc8eab387a0a09ee4a5b94977d640b74bb45dbb668"
EPOCHS = 8


def require(ok, message):
    if not ok:
        raise ValueError(message)


def load_rig(ext):
    assets = HERE.parents[1] / "assets/avatars/drawn"
    fit.baseline = (assets / "gaussian-01/john.splat").read_bytes()
    fit.motion = (assets / "gaussian-02/john.face").read_bytes()
    require(
        fit.sha(fit.baseline) == MODEL and fit.sha(fit.motion) == RIG, "Unknown rig"
    )
    fit.fmt = np.dtype(
        [("pos", "<3f"), ("scale", "<3f"), ("rgba", "4u1"), ("quat", "4u1")]
    )
    fit.data = np.frombuffer(fit.baseline, fit.fmt)
    fit.N = len(fit.data)
    fit.xyz = fit.data["pos"].astype(float)
    fit.axis_fit, fit.n_axes = True, 3
    fit.compile_renderer(ext, True)
    fit.initialize_renderer(ext)


def bounded(value, low, high):
    return type(value) in (float, int) and low <= value <= high and math.isfinite(value)


def camera_spec(view, side):
    require(
        bounded(view.get("yaw"), -65, 65) and bounded(view.get("pitch"), -40, 40),
        "Invalid pose",
    )
    w = view.get("weights")
    require(
        isinstance(w, list) and len(w) == 12 and all(bounded(x, 0, 1) for x in w),
        "Invalid expression",
    )
    camera = view.get("camera")
    limits = [(side / 2, 12 * side)] * 2 + [(0, side)] * 2 + [(-0.25, 0.25)] * 2
    limits += [(0.5, 3), (-35, 35)]
    require(
        isinstance(camera, list)
        and len(camera) == 8
        and all(bounded(x, a, b) for x, (a, b) in zip(camera, limits)),
        "Invalid camera",
    )
    return fit.geometry(view, side, fit.dAxes)


def read_local(folder, name, limit):
    require(
        isinstance(name, str)
        and re.fullmatch(r"[A-Za-z0-9_-]{1,64}\.png|manifest\.json", name),
        "Invalid local filename",
    )
    path = folder / name
    require(
        not path.is_symlink() and path.is_file() and path.stat().st_size <= limit,
        "Expected a bounded local file",
    )
    return path.read_bytes()


def inputs(folder, consent, internal=False):
    require(internal or consent, "Explicit consent confirmation required")
    raw = read_local(folder, "manifest.json", 131072)
    manifest = json.loads(raw)
    require(
        isinstance(manifest, dict)
        and manifest.get("version") == 1
        and manifest.get("model") == MODEL
        and manifest.get("rig") == RIG,
        "Wrong rig or schema",
    )
    if internal:
        require(manifest.get("source") == "synthetic", "Unexpected internal source")
    else:
        require(
            manifest.get("source") == "photo"
            and manifest.get("trainingConsent") is True,
            "Expected a consented photo capture",
        )
    views = manifest.get("views")
    require(
        isinstance(views, list) and 5 <= len(views) <= 32,
        "Require 5–32 calibrated views",
    )
    frames, seen, groups, yaws = [], set(), {}, set()
    pixels = 0
    for view in views:
        require(isinstance(view, dict), "Invalid view")
        split = view.get("split")
        group = view.get("take")
        require(
            split in ("train", "holdout")
            and isinstance(group, str)
            and re.fullmatch(r"[A-Za-z0-9_-]{1,32}", group),
            "Missing take or split",
        )
        require(
            groups.setdefault(group, split) == split, "Capture take overlaps splits"
        )
        png = read_local(folder, view.get("image"), 4_000_000)
        require(
            len(png) > 32
            and png[:16] == b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
            and png[24:26] == b"\x08\x06",
            "Expected 8-bit RGBA PNG",
        )
        side, height = struct.unpack_from(">II", png, 16)
        pixels += side**2
        require(
            side == height and 128 <= side <= 768 and pixels <= 8_000_000,
            "Invalid crop size",
        )
        bgra = cv2.imdecode(np.frombuffer(png, "u1"), cv2.IMREAD_UNCHANGED)
        require(bgra is not None and bgra.shape == (side, side, 4), "Corrupt PNG")
        rgb = bgra[:, :, 2::-1]
        fingerprint = fit.sha(rgb.tobytes())
        require(fingerprint not in seen, "Duplicate image")
        seen.add(fingerprint)
        cam = camera_spec(view, side)
        if split == "train":
            yaws.add(view["yaw"])
        alpha = bgra[:, :, 3:4].astype("f") / 255
        # Alpha is confidence, not a background to bake into the appearance.
        # Subtract two renders to estimate transmittance of the immutable rig.
        white = fit.render(cam, fit.initial, bg=(255,) * 3)[0]
        black = fit.render(cam, fit.initial, bg=(0,) * 3)[0]
        support = (white - black)[:, :, :1] < 0.06
        mask = alpha * support
        require(
            mask.mean() >= 0.04 and mask.sum() >= 0.75 * alpha.sum(),
            "Check calibration and foreground mask",
        )
        frames.append((split, cam, rgb.astype("f") / 255, mask))
    require(
        len(yaws) >= 3
        and min(yaws) <= -10
        and max(yaws) >= 10
        and sum(s == "holdout" for s, *_ in frames) >= 2,
        "Missing independent angles or holdouts",
    )
    return frames


def train(views, details=False):
    """Quantized RGB, bounded Adam. Only the supervised foreground contributes."""
    require(
        views and all(row[0] == "train" for row in views), "Holdout in training set"
    )
    areas = [detail.regions(cam, mask) for _, cam, _, mask in views] if details else []
    start = fit.initial[:, :3]
    p = start.copy()
    m, v = np.zeros_like(p), np.zeros_like(p)
    lo, hi = np.maximum(start - 0.09, 0), np.minimum(start + 0.09, 1)
    rng = np.random.default_rng(13)
    steps = np.concatenate([rng.permutation(len(views)) for _ in range(EPOCHS)])
    packed = fit.initial.copy()
    for k, i in enumerate(steps, 1):
        _, cam, target, mask = views[i]
        packed[:, :3] = np.rint(p * 255) / 255
        output = fit.render(cam, packed)[0]
        # The native loss is 1/2 L2. Stop-gradient target gives exact masked
        # Huber derivative while ignoring occluders and all unlabeled pixels.
        if details:
            effective = output + detail.residual(target, output, mask, areas[i])
        else:
            effective = output + mask * np.clip(target - output, -0.04, 0.04)
        grad = fit.render(cam, packed, np.ascontiguousarray(effective, "f"))[1][:, :3]
        grad += 0.003 * (p - start)
        require(np.isfinite(grad).all(), "Unstable gradient")
        m = 0.90 * m + 0.10 * grad
        v = 0.99 * v + 0.01 * grad**2
        rate = 0.004 * (1.1 + np.cos(np.pi * k / len(steps)))
        p -= rate * (m / (1 - 0.9**k)) / (np.sqrt(v / (1 - 0.99**k)) + 0.0003)
        np.clip(p, lo, hi, out=p)
    candidate = fit.data.copy()
    candidate["rgba"][:, :3] = fit.pixels(p)
    return candidate.tobytes()


def evaluate(frames, candidate, out, synthetic, details=False):
    prior = np.frombuffer(fit.baseline, "u1").reshape(-1, 32)
    fitted = np.frombuffer(candidate, "u1").reshape(-1, 32)
    require(
        np.array_equal(prior[:, :24], fitted[:, :24])
        and np.array_equal(prior[:, 27:], fitted[:, 27:]),
        "Non-color rig change",
    )
    require(
        np.abs(prior[:, 24:27].astype(int) - fitted[:, 24:27]).max() <= 23,
        "Color shift exceeds bound",
    )
    trained = fit.model(candidate)[0]
    results = []
    for split, cam, target, mask in frames:
        row = {"split": split}
        areas = detail.regions(cam, mask) if details else {}
        for label, model in (("prior", fit.initial), ("candidate", trained)):
            rgb = fit.render(cam, model)[0]
            if details:
                row[label + "Detail"] = {
                    name: detail.measure(rgb, target, weight)
                    for name, weight in areas.items()
                }
            delta = fit.pixels(rgb).astype(float) - fit.pixels(target)
            mse = np.sum(mask * delta**2) / (3 * mask.sum())
            row[label + "Psnr"] = float(10 * np.log10(255**2 / max(mse, 1e-12)))
            row[label + "Mae"] = float(np.sum(mask * abs(delta)) / (3 * mask.sum()))
            if (
                synthetic
                and split == "holdout"
                and not (out / (label + ".png")).exists()
            ):
                fit.save(str(out / (label + ".png")), rgb)
                if label == "candidate":
                    fit.save(str(out / "target.png"), target)
        results.append(row)
    hold = [row for row in results if row["split"] == "holdout"]
    summary = {
        key: float(np.mean([row[key] for row in hold]))
        for key in hold[0]
        if key != "split" and not key.endswith("Detail")
    }
    passed = (
        summary["candidatePsnr"] > summary["priorPsnr"] + 0.1
        and summary["candidateMae"] < summary["priorMae"]
        and all(row["candidatePsnr"] >= row["priorPsnr"] - 0.05 for row in hold)
    )
    if details:
        summary["features"], detail_ok = detail.review(hold)
        passed = passed and detail_ok
    report = {
        "source": "synthetic" if synthetic else "photo",
        "model": MODEL,
        "rig": RIG,
        "epochs": EPOCHS,
        "holdout": summary,
        "scores": results,
        "accepted": passed,
        "candidate": fit.sha(candidate) if passed else None,
    }
    (out / "scores.json").write_text(
        json.dumps(report, indent=2, allow_nan=False) + "\n"
    )
    if passed:
        (out / "john.splat").write_bytes(candidate)
        (out / "john.face").write_bytes(fit.motion)
    return report


def synthetic_fixture(folder, side=256):
    """A known spatial color shift, rendered into calibrated masked crops."""
    views = []
    shifted = fit.initial.copy()
    x, y, z = fit.xyz.T
    tint = np.c_[
        0.033 + 0.011 * np.sin(64 * y),
        -0.016 + 0.01 * np.cos(32 * x),
        0.025 * np.cos(56 * z),
    ]
    shifted[:, :3] = np.clip(shifted[:, :3] + tint, 0, 1)
    for i, yaw in enumerate((-25, -12, 0, 10, 18, 26, -18, 5, 22)):
        split = "train" if i < 6 else "holdout"
        pose = fit.pose(
            yaw,
            i % 6 - 3,
            blink=0.35 * (i % 3),
            jaw=0.12 * (i % 4),
            smile=0.1 * (i % 3),
        )
        f = 3.9 * side
        view = dict(
            pose,
            take=split,
            split=split,
            image=f"view_{i}.png",
            camera=[
                f,
                f * 0.99,
                side * 0.49,
                side * 0.51,
                0.004 * (i % 4 - 2),
                0.004,
                1.35,
                i % 5 - 2,
            ],
        )
        cam = camera_spec(view, side)
        target = fit.render(cam, shifted)[0]
        white = fit.render(cam, shifted, bg=(255,) * 3)[0]
        black = fit.render(cam, shifted, bg=(0,) * 3)[0]
        mask = (white - black)[:, :, 0] < 0.025
        bgra = np.dstack([fit.pixels(target)[:, :, ::-1], mask.astype("u1") * 255])
        require(
            cv2.imwrite(str(folder / view["image"]), bgra), "Cannot save synthetic crop"
        )
        views.append(view)
    doc = {
        "version": 1,
        "model": MODEL,
        "rig": RIG,
        "source": "synthetic",
        "views": views,
    }
    (folder / "manifest.json").write_text(json.dumps(doc, indent=2) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    src = parser.add_mutually_exclusive_group(required=True)
    src.add_argument("--captures", type=Path)
    src.add_argument("--synthetic", action="store_true")
    parser.add_argument(
        "--confirm-consent",
        action="store_true",
        help="Confirm rights and informed permission for this subject and training use",
    )
    parser.add_argument(
        "--details", action="store_true",
        help="Fit local contrast and gate export on held-out eye and lip errors",
    )
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    if not __debug__ or (args.captures and not args.confirm_consent):
        parser.error("Use Python without -O and confirm consent for any external input")
    os.umask(0o077)
    out = args.out.resolve()
    if args.captures and args.captures.resolve().is_relative_to(HERE.parents[1]):
        parser.error("Keep captures outside the repository")
    if out.is_relative_to(HERE.parents[1]):
        parser.error("Choose a private directory outside the repository")
    out.mkdir(mode=0o700, parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory() as tmp:
        load_rig(Path(tmp) / "fit.so")
        folder = args.captures
        if args.synthetic:
            folder = out / "synthetic"
            folder.mkdir()
            synthetic_fixture(folder)
        frames = inputs(folder, args.confirm_consent, args.synthetic)
        candidate = train([row for row in frames if row[0] == "train"], args.details)
        report = evaluate(frames, candidate, out, args.synthetic, args.details)
        print(json.dumps(report["holdout"]))
        if not report["accepted"]:
            raise SystemExit("Candidate rejected. See scores.json")


if __name__ == "__main__":
    main()
