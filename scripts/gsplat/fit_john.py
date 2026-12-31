"""Quantization-aware appearance and footprint fitting for an existing animatable portrait.
The float archive is the only source. No photographs, recordings, service or network.
"""

import argparse
import os
import subprocess
import tempfile
from pathlib import Path

os.environ.update(
    VECLIB_MAXIMUM_THREADS="1", OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1"
)
import ctypes as c
import hashlib
import json
import struct
import sys
import time
import zipfile

import cv2
import numpy as np

cv2.setNumThreads(1)

SOURCE_SHA256 = "41d384bfe1df47ba3cc6121acab861ef504399d84bad256103ea3352137240f6"


def run():
    """Fit a private candidate without replacing any checked-in assets."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--archive", required=True, type=Path, help="Original supported John.zip"
    )
    parser.add_argument(
        "--out", required=True, type=Path, help="New private output directory"
    )
    parser.add_argument(
        "--refine-from", type=Path,
        help="A first-stage john.splat to refine with independent principal scales",
    )
    args = parser.parse_args()
    if not __debug__:
        parser.error("Run Python without -O so the numeric checks are enabled")
    home = Path(__file__).resolve().parent
    # Isolated Python (-I) omits this script directory by default.
    sys.path.insert(0, str(home))
    global source_loader
    import convert as source_loader

    if args.archive.stat().st_size > source_loader.MAX_FILE:
        parser.error("Oversized archive")
    bundle = args.archive.read_bytes()
    if hashlib.sha256(bundle).hexdigest() != SOURCE_SHA256:
        parser.error("Expected the documented full-precision John preset")
    prior = None
    if args.refine_from is not None:
        if args.refine_from.stat().st_size != 20018 * 32:
            parser.error("Unexpected first-stage size")
        prior = args.refine_from.read_bytes()
    target = args.out.resolve()
    target.mkdir(parents=True, mode=0o700, exist_ok=False)
    with tempfile.TemporaryDirectory(prefix="fit-john-") as tmp:
        ext = Path(tmp) / "fit.so"
        compile_renderer(ext, prior is not None)
        original = Path.cwd()
        try:
            os.chdir(target)
            initialize(bundle, ext, prior)
            fit(16 if axis_fit else 10)
        finally:
            os.chdir(original)
    print("Saved candidate to", target)


def compile_renderer(ext, independent_axes):
    home = Path(__file__).resolve().parent
    subprocess.run(
        [
            os.environ.get("CXX", "c++"),
            "-O3",
            *(["-DAXIS_FIT"] if independent_axes else []),
            "-std=c++17",
            "-fPIC",
            "-dynamiclib" if sys.platform == "darwin" else "-shared",
            str(home / "fit_john.cc"),
            "-o",
            str(ext),
        ],
        check=True,
    )


def check_prior(source, prior, layout):
    """Allow ordinary rounding differences across supported compilers."""
    if len(prior) != len(source):
        raise ValueError("Unexpected first-stage size")
    original, fitted = (np.frombuffer(b, layout) for b in (source, prior))
    scales = fitted["scale"].astype(float)
    low = original["scale"] * np.exp(-0.211)
    high = original["scale"] * np.exp(0.101)
    delta = np.abs(fitted["rgba"].astype(int) - original["rgba"])
    if (
        not np.array_equal(original["pos"], fitted["pos"])
        or not np.array_equal(original["quat"], fitted["quat"])
        or not np.all((scales >= low) & (scales <= high))
        or np.any(delta > [34, 34, 34, 62])
    ):
        raise ValueError("Expected a first-stage fit of the same John rig")


def initialize(bundle, ext, prior=None):
    # One immutable source rig and one native rasterizer for this CLI process.
    global baseline, motion, fmt, data, N, raw, xyz, axis_fit, n_axes
    global ref, axes
    import io

    baseline, motion = source_loader.convert(bundle)
    fmt = np.dtype([("pos", "<3f"), ("scale", "<3f"), ("rgba", "4u1"), ("quat", "4u1")])
    axis_fit = prior is not None
    n_axes = 3 if axis_fit else 1
    if axis_fit:
        check_prior(baseline, prior, fmt)
        baseline = prior
    data = np.frombuffer(baseline, fmt)
    N = len(data)
    assert N == 20018
    with zipfile.ZipFile(io.BytesIO(bundle)) as zip:
        count, rows = source_loader.offsets(zip.read("John/offset.ply"))
        assert count == N
        raw = np.asarray(list(rows))
        xyz = (
            np.asarray(
                source_loader.glb_vectors(zip.read("John/skin.glb"), N, False)[0]
            )
            + raw[:, :3]
        )
    assert np.array_equal(xyz.astype("f"), data["pos"])
    ref = np.c_[raw[:, 6:9], 1 / (1 + np.exp(-raw[:, 9])), np.zeros((N, n_axes))].astype("f")
    axes = quat(raw[:, 13:], np.exp(raw[:, 10:13]))
    initialize_renderer(ext)
    if not axis_fit:
        assert np.max(np.abs(initial[:, :4] - ref[:, :4])) < 0.501 / 255


def initialize_renderer(ext):
    # Shared between the full-precision teacher and calibrated capture fitter.
    global F, initial, dAxes, mouth, inside, axes_m, lib
    F = np.zeros((12, N, 3), np.float64)
    assert struct.unpack_from("<4sI", motion) == (b"CF2\xff", N)
    ptr = 8
    for ch in F:
        (n,) = struct.unpack_from("<I", motion, ptr)
        ptr += 4
        cols = np.frombuffer(motion, [("idx", "<u2"), ("m", "<3f")], n, ptr)
        ch[cols["idx"]] = cols["m"]
        ptr += n * 14
    assert ptr == len(motion)
    initial, dAxes = model(baseline)
    mouth, inside, axes_m = interior()
    lib = c.CDLL(str(ext))
    if lib.attributes_per_splat() != 4 + n_axes:
        raise ValueError("Incompatible native fitter")
    lib.raster.argtypes = [c.c_int, c.c_int] + [c.c_void_p] * 7
    lib.raster.restype = c.c_int


def sha(b):
    return hashlib.sha256(b).hexdigest()


def quat(q, scale):
    w, x, y, z = (q / np.linalg.norm(q, axis=1, keepdims=True)).T
    R = np.array(
        [
            [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
            [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
            [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
        ]
    ).transpose(2, 0, 1)
    return R * scale[:, None, :]


def model(encoded):
    d = np.frombuffer(encoded, fmt)
    assert len(d) == N and np.array_equal(d["pos"], data["pos"])
    return np.c_[d["rgba"] / 255.0, np.zeros((N, n_axes))].astype("f"), quat(
        d["quat"].astype(float) - 128, d["scale"]
    )


# Match runtime's mouth occlusion points in both branches. They are never trained or saved.
def interior():
    center = np.average(xyz, weights=np.sum(F[3] ** 2, axis=1), axis=0)
    i = np.arange(25)
    extra = (
        center + np.c_[(i % 5 - 2) * 0.006, (i // 5 - 2) * 0.004, np.full(25, -0.023)]
    )
    extra_op = np.c_[
        np.array([[99, 39, 53]] * 10 + [[47, 14, 20]] * 15) / 255,
        np.ones(25),
        np.zeros((25, n_axes)),
    ]
    return (
        extra,
        extra_op.astype("f"),
        np.tile(np.diag([0.005, 0.0045, 0.002]), (25, 1, 1)),
    )


def pose(
    yaw=0,
    pitch=0,
    jaw=0,
    blink=0,
    smile=0,
    press=0,
    funnel=0,
    pucker=0,
    stretch=0,
    roll=0,
    x=0,
    y=0,
    span=0.35,
):
    return dict(
        yaw=yaw,
        pitch=pitch,
        span=span,
        weights=[
            jaw,
            blink,
            smile,
            press,
            funnel,
            pucker,
            stretch,
            roll,
            max(x, 0),
            max(-x, 0),
            max(y, 0),
            max(-y, 0),
        ],
    )


def geometry(view, side, B, source=False):
    w = np.array(view["weights"])
    q = np.vstack([xyz if source else data["pos"], mouth]).astype(float)
    for row in np.flatnonzero(w):
        q[:N] += w[row] * F[row]
    q[N:, 1] -= 0.019 * w[0]
    q -= np.array([0, 1.663, 0.055])
    a, b = np.radians([view["yaw"], view["pitch"]])
    cx, sx, cy, sy = np.cos(a), np.sin(a), np.cos(b), np.sin(b)
    R = np.array([[cx, 0, sx], [sx * sy, cy, -cx * sy], [-cy * sx, sy, cx * cy]])
    if "camera" in view:
        fx, fy, px, py, tx, ty, distance, roll = view["camera"]
        c0, s0 = np.cos(np.radians(roll)), np.sin(np.radians(roll))
        R = np.array([[c0, -s0, 0], [s0, c0, 0], [0, 0, 1]]) @ R
    else:
        distance = 1.35
        fx = fy = distance * side / view["span"]
        px = py = side / 2
        tx = ty = 0
    viewxyz = q @ R.T
    viewxyz[:, :2] += [tx, ty]
    z = viewxyz[:, 2]
    # Stable far-to-near depth bins as in depthOrder.ts, then traverse in reverse.
    bins = np.floor((z - z.min()) * (16383 / (z.max() - z.min()))).astype("i")
    order = np.ascontiguousarray(np.argsort(bins, kind="stable")[::-1], dtype=np.int32)
    Z = distance - z
    if np.min(Z) < 0.1:
        raise ValueError("Camera intersects head")
    uv = viewxyz[:, :2] * [fx, -fy] / Z[:, None] + [px, py]
    basis = R @ np.concatenate([B, axes_m])
    u = (basis[:, 0, :] + (viewxyz[:, 0] / Z)[:, None] * basis[:, 2, :]) * (fx / Z)[
        :, None
    ]
    v = (basis[:, 1, :] + (viewxyz[:, 1] / Z)[:, None] * basis[:, 2, :]) * (-fy / Z)[
        :, None
    ]
    if axis_fit:
        cov = np.c_[uv, u, v]
    else:
        cov = np.c_[uv, np.sum(u * u, axis=1), np.sum(u * v, axis=1), np.sum(v * v, axis=1)]
    mask = np.clip((w[0] - 0.02) / 0.27, 0.0, 1.0)
    return side, order, np.ascontiguousarray(cov, "f"), mask * mask * (3 - 2 * mask)


def render(camera, attr, target=None, bg=(13, 39, 44)):
    side, order, cov, gate = camera
    a = np.ascontiguousarray(np.concatenate([attr, inside]), dtype="f")
    a[N:, 3] *= gate
    color = np.ascontiguousarray(np.array(bg) / 255, dtype="f")
    out = np.empty((side, side, 3), "f")
    grad = np.zeros_like(a)
    assert side > 0 and color.shape == (3,)
    assert order.dtype == np.int32 and order.flags.c_contiguous
    assert order.min() >= 0 and order.max() < N + 25
    assert cov.dtype == np.float32 and cov.flags.c_contiguous
    assert (
        order.shape == (N + 25,)
        and cov.shape == (N + 25, 8 if axis_fit else 5)
        and a.shape == grad.shape == (N + 25, 4 + n_axes)
    )
    assert target is None or (
        target.flags.c_contiguous and target.shape == out.shape and target.dtype == "f"
    )
    lib.raster(
        side,
        len(order),
        order.ctypes.data,
        cov.ctypes.data,
        a.ctypes.data,
        color.ctypes.data,
        out.ctypes.data,
        target.ctypes.data if target is not None else None,
        grad.ctypes.data,
    )
    return out, grad[:N]


def teacher(view, side):
    # Render 9 subpixels per output pixel at native float precision before area integration.
    return cv2.resize(
        render(geometry(view, side * 3, axes, True), ref)[0],
        (side, side),
        interpolation=cv2.INTER_AREA,
    )


def encoded(attr):
    d = data.copy()
    d["rgba"] = np.rint(np.clip(attr[:, :4], 0, 1) * 255).astype("uint8")
    d["scale"] *= np.exp(attr[:, 4:])
    return d.tobytes()


def pixels(img):
    return np.clip(np.rint(img * 255), 0, 255).astype("u1")


def save(name, img):
    if not cv2.imwrite(name, pixels(img)[:, :, ::-1]):
        raise OSError("Could not write preview")


def score(y, t):
    e = pixels(y).astype(float) - pixels(t)
    return float(10 * np.log10(255**2 / np.mean(e**2))), float(np.mean(abs(e)))


# Fixed partitions. No held-out target enters optimization or checkpoint selection.
trainset = {
    "center": (pose(), 512),
    "eyes_right": (pose(-8, -3, x=0.45, smile=0.15), 448),
    "closed": (pose(9, 0, press=0.54), 384),
    "open": (pose(-6, 5, jaw=0.55, stretch=0.32), 400),
    "blink": (pose(2, -4, blink=0.93), 512),
    "speaking": (pose(11, 3, jaw=0.4, smile=0.32), 448),
    "round": (pose(-9, -5, jaw=0.26, funnel=0.32, pucker=0.24, x=0.3), 384),
    "up": (pose(5, -2, x=-0.35, y=0.2), 512),
    "rest": (pose(0, 2), 320),
    "listen": (pose(-11, 2, smile=0.3, x=0.3), 448),
    "roll": (pose(6, -4, jaw=0.18, roll=0.36, y=-0.13), 384),
    "smile": (pose(-2, 0, smile=0.51), 512),
}
refinement_views = {
    "side_l": (pose(-15, -2, jaw=0.28, smile=0.14, x=-0.12), 448),
    "side_r": (pose(14, 4, funnel=0.25, jaw=0.4, y=0.23), 448),
    "glance": (pose(1, 1, x=-0.33, smile=0.23, y=0.12), 416),
    "awake": (pose(-6, 2, blink=0.25, x=0.25), 352),
    "brow": (pose(8, -4, blink=0.45, jaw=0.2, stretch=0.24), 480),
    "contact": (pose(2, -1, press=0.28, jaw=0.04, smile=0.08), 480),
    "slight": (pose(-3, 5, blink=0.12, jaw=0.12), 512),
    "speaking_l": (pose(4, 2, jaw=0.28, pucker=0.25), 512),
}
heldout = {
    "portrait": (pose(3, 1, x=-0.1, smile=0.175), 512),
    "consonant": (pose(-4, -1, press=0.63, jaw=0.045, x=0.12), 448),
    "vowel": (pose(7, -1, jaw=0.61, funnel=0.37), 384),
    "nod": (pose(-1, 6, y=0.19), 448),
    "half_blink": (pose(-7, -1, blink=0.53), 512),
    "listening": (pose(0, -1, smile=0.16, x=0.21), 320),
    "outside_left": (pose(-14, 2, x=0.28), 512),
    "outside_right": (pose(14, -1, jaw=0.15, smile=0.2, x=-0.31), 512),
}


def frame(name, spec, split):
    view, side = spec
    sk = geometry(view, side, dAxes)
    target = teacher(view, side)
    return name, split, view, sk, target


def fit(epochs):
    rng = np.random.default_rng(20261227)
    start = time.monotonic()
    views = trainset | refinement_views if axis_fit else trainset
    stock = [frame(name, s, "train") for name, s in views.items()]
    print("Train views in", time.monotonic() - start)
    p = initial.copy()
    m = np.zeros_like(p)
    v = np.zeros_like(p)
    # Bound the update relative to the prior. The independent scale stage
    # starts with smaller color steps and permits changes to aspect ratio.
    if axis_fit:
        limits = [0.075] * 3 + [0.19]
        low, high = -0.26, 0.18
        steps = np.array([0.0025] * 3 + [0.005] + [0.0065] * 3, "f")
        prior_weight, minimum, eps = 0.006, 0.015, 0.0006
    else:
        limits = [0.13] * 3 + [0.24]
        low, high = -0.21, 0.10
        steps = np.array([0.006, 0.006, 0.006, 0.011, 0.009], "f")
        prior_weight, minimum, eps = 0.025, 0.08, 0.0015
    lo = np.maximum(
        initial - (limits + [-low] * n_axes), [0] * 4 + [low] * n_axes
    ).astype("f")
    hi = np.minimum(
        initial + (limits + [high] * n_axes), [1] * 4 + [high] * n_axes
    ).astype("f")
    total = epochs * len(stock)
    for step, i in enumerate(
        np.concatenate([rng.permutation(len(stock)) for _ in range(epochs)]), start=1
    ):
        name, split, view, sk, target = stock[i]
        q = p.copy()
        q[:, :4] = np.rint(q[:, :4] * 255) / 255  # straight-through packed 8-bit values
        img, g = render(sk, q, target)
        if not np.all(np.isfinite(g)):
            raise ValueError("Nonfinite gradient")
        # Local gradients are sums over projected pixels. A soft prior prevents weakly
        # visible points from acquiring arbitrary colors from one isolated ray.
        g += prior_weight * (p - initial)
        m = 0.90 * m + 0.10 * g
        v = 0.99 * v + 0.01 * g * g
        factor = minimum + (1 - minimum) * 0.5 * (1 + np.cos(np.pi * step / total))
        p -= (
            steps
            * factor
            * (m / (1 - 0.9**step))
            / (np.sqrt(v / (1 - 0.99**step)) + eps)
        )
        np.clip(p, lo, hi, out=p)
        if step % len(stock) == 0:
            b = encoded(p)
            print(
                "Epoch",
                step // len(stock),
                "elapsed",
                round(time.monotonic() - start, 2),
                "last train view",
                name,
                "PSNR",
                round(score(img, target)[0], 3),
                "digest",
                sha(b)[:12],
            )

    b = encoded(p)
    decoded, student = model(b)
    # Evaluate exactly the serialized fp32 scale, not the optimizer's log adjustment.
    weights = [*stock, *(frame(k, s, "holdout") for k, s in heldout.items())]
    out = []
    for name, split, view, sk, target in weights:
        before = render(sk, initial)[0]
        after = render(geometry(view, sk[0], student), decoded)[0]
        p0, e0 = score(before, target)
        p1, e1 = score(after, target)
        out.append(
            dict(
                name=name,
                split=split,
                side=sk[0],
                pose=view,
                psnr_before=p0,
                psnr_after=p1,
                mae_before=e0,
                mae_after=e1,
            )
        )
        print(name, round(p0, 3), round(p1, 3), round(e0, 3), round(e1, 3))
        if name == "portrait":
            save("baseline.png", before)
            save("trained.png", after)
            save("target.png", target)

    def summary(label):
        rows = [r for r in out if r["split"] == label]
        return dict(
            count=len(rows),
            **{
                k: float(np.mean([r[k] for r in rows]))
                for k in ("psnr_before", "psnr_after", "mae_before", "mae_after")
            },
        )

    got = np.frombuffer(b, fmt)
    stats = dict(
        views=out,
        train=summary("train"),
        holdout=summary("holdout"),
        point_count=N,
        train_steps=total,
        scales_per_point=n_axes,
        seed=20261227,
        elapsed_seconds=round(time.monotonic() - start, 2),
        colors_changed=int(
            np.sum(np.any(data["rgba"][:, :3] != got["rgba"][:, :3], axis=1))
        ),
        opacity_changed=int(np.sum(data["rgba"][:, 3] != got["rgba"][:, 3])),
        scale_changed=int(np.sum(np.any(data["scale"] != got["scale"], axis=1))),
        source_sha256=SOURCE_SHA256,
        base_sha256=sha(baseline),
        rig_sha256=sha(motion),
        model_sha256=sha(b),
    )
    assert stats["holdout"]["psnr_after"] > stats["holdout"]["psnr_before"]
    assert stats["holdout"]["mae_after"] < stats["holdout"]["mae_before"]
    assert np.array_equal(data["pos"], got["pos"]) and np.array_equal(
        data["quat"], got["quat"]
    )
    assert np.all(np.isfinite(got["scale"])) and np.all(got["scale"] > 0)
    Path("model").mkdir(exist_ok=True)
    Path("model/john.face").write_bytes(motion)
    Path("model/john.splat").write_bytes(b)
    Path("scores.json").write_text(json.dumps(stats, indent=2) + "\n")
    print("RESULT", stats["holdout"])


if __name__ == "__main__":
    run()
