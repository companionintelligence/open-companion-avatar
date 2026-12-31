"""Private GNM V4 shape fitting and transfer to the active Companion rig."""

import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

import numpy as np

# The exact scripts reviewed at kesusugar/turntable-person 564f8a8. Do not run
# code from the job, load user-provided pickles or trust a mutable git checkout.
SOURCE_SHA = "564f8a8994888a7b70f4b1f2ba35632dbea548c2"
FILES = {
    "chain/person.py": "8be09fce8e6ca0ebaa95aa5aa73d9edd4240e57e0a3e5e39148618897d48b6f2",
    "gnm/step1.py": "e98042781bb593e52703b857ebca12bbbded063ddd6e4774ef99b3c7be97b177",
    "gnm/step2.py": "329b9d336a289c64ae2e0095d3439fd6c7577a869d99c58363f6db0674b1d1bf",
    "gnm/step3.py": "64fd82c0270557400d2cd1f09724a05bfbd9fc241151c68bd98990d8145b75f8",
    "gnm/expressions.py": "0485397120b0415874795d55e22e522cd0cb34181df81842fbdb9ca96b243f92",
}
VIEWS = (0, 45, 315)


def view_residuals(mesh):
    """Measure model reprojection against predicted landmarks, in input pixels."""
    observed = mesh["lm_coordinates"]
    projected = mesh["lm2"]
    if (
        observed.ndim != 3
        or observed.shape[0] != len(VIEWS)
        or observed.shape[1] == 0
        or observed.shape[2] != 2
        or projected.shape != observed.shape
        or not np.array_equal(mesh["frames"], np.arange(len(VIEWS)))
    ):
        raise ValueError("The fitted landmarks are missing or out of order.")
    distance = np.linalg.norm(projected - observed, axis=-1)
    if not np.isfinite(distance).all():
        raise ValueError("Non-finite multiview landmark projection.")
    return [
        {
            "angle": angle,
            "points": len(errors),
            "medianPx": round(float(np.median(errors)), 3),
            "p95Px": round(float(np.percentile(errors, 95)), 3),
        }
        for angle, errors in zip(VIEWS, distance)
    ]


def projected_marks(mesh, size, front):
    """Use the fitted frontal geometry for portrait registration on headless workers."""
    # A projection in the wrong place would paint cheek detail across the mouth.
    # Leave the original fit alone if a clear, level frontal view is unavailable.
    if front["medianPx"] > min(size) * 0.01 or front["p95Px"] > min(size) * 0.05:
        return None
    groups = dict(zip(mesh["gn"], mesh["groups"] > 0.5))
    points = mesh["v2"][0] / np.asarray(size)
    regions = {
        "left": groups["pupils"] & groups["left_eye"],
        "right": groups["pupils"] & groups["right_eye"],
        "jaw": groups["chin_region"],
        "lips": groups["upper_lip"] | groups["lower_lip"],
    }
    marks = {}
    for name, selected in regions.items():
        region = points[selected]
        if not len(region) or not np.all((region >= 0) & (region <= 1)):
            return None
        marks[name] = region.tolist()
    eyes = np.asarray([np.mean(marks[key], axis=0) for key in ("left", "right")])
    if abs(eyes[0, 1] - eyes[1, 1]) > 0.025:
        return None
    return marks


def upstream(directory, images, options):
    """Run Turntable Person on the three facial views with both eyes visible."""
    if not 1 <= options.steps <= 5000 or not 0 <= options.focal_px <= 30000:
        raise ValueError("Invalid GNM step count or focal length.")
    python = options.gnm_python.absolute()
    with tempfile.TemporaryDirectory(dir=directory) as work:
        root = Path(work)
        for name, checksum in FILES.items():
            data = (options.gnm_source / "scripts" / name).read_bytes().replace(b"\r\n", b"\n")
            if hashlib.sha256(data).hexdigest() != checksum:
                raise ValueError(f"Use unmodified Turntable Person at {SOURCE_SHA} for {name}.")
            dest = root / "scripts" / name
            dest.parent.mkdir(exist_ok=True, parents=True)
            dest.write_bytes(data)
        person = root / "subject"
        frames = person / "frames"
        frames.mkdir(parents=True)
        for index, angle in enumerate(VIEWS):
            images["face", angle].save(frames / f"{index:03}.png")
        settings = {
            "face": "frames",
            "gnm": {"frames": [0, 1, 2], "steps": options.steps, "focal": options.focal_px, "prior": 0.02},
        }
        (person / "person.json").write_text(json.dumps(settings))
        env = dict(os.environ, TP_WORK=str(root), OPENBLAS_NUM_THREADS="1")
        times = {}
        for stage in ("step1", "step2", "step3", "expressions"):
            print(f"Running Turntable Person {stage}", flush=True)
            command = [str(python), "-I", "-u", str(root / "scripts/gnm" / (stage + ".py")), str(person)]
            start = time.monotonic()
            subprocess.run(command, cwd=root, env=env, check=True, timeout=3600)
            times[stage] = round(time.monotonic() - start, 2)
        with np.load(person / "gnm/mesh.npz", allow_pickle=False) as mesh:
            neutral = mesh["neutral"]
            if neutral.shape != (17821, 3) or not np.all(np.isfinite(neutral)):
                raise ValueError("The multiview optimization diverged. Check orientation and focal length.")
            report = {
                "source": SOURCE_SHA,
                "steps": options.steps,
                "fixedFocalPx": options.focal_px or None,
                "stageSeconds": times,
                "views": view_residuals(mesh),
            }
            # Keep neutral facial geometry and the compatible expression basis only.
            # No per-frame poses, credentials, video paths or pickle files are retained.
            with np.load(root / "shared/xr.npz", allow_pickle=False) as xr:
                names, basis = xr["names"], xr["basis"]
                if (
                    names.shape != (68,)
                    or len(np.unique(names)) != 68
                    or basis.shape != (68, *neutral.shape)
                    or not np.isfinite(basis).all()
                ):
                    raise ValueError("GNM OpenXR expression data does not match the neutral head.")
                np.savez_compressed(
                    directory / "head-openxr.npz",
                    neutral=neutral,
                    triangles=mesh["T"],
                    names=names,
                    basis=basis,
                )
            (directory / "multiview.json").write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")
            return neutral, projected_marks(mesh, images["face", 0].size, report["views"][0])


def anchors(vertices, groups):
    """Linear distances between fixed template landmarks, in metres."""
    skin = groups["skin_exterior"]

    def at(group, axis, high):
        idx = np.flatnonzero(group)
        vals = vertices[idx, axis]
        return idx[vals.argmax() if high else vals.argmin()]

    def width(y):
        section = skin & (abs(vertices[:, 1] - y) < 0.004)
        return (at(section, 0, True), at(section, 0, False), 0)

    eyes = skin & (abs(vertices[:, 1] - 0.303) < 0.004)
    jaw = groups["chin_region"]
    lips = groups["upper_lip"]
    eye = at(groups["left_eye"], 2, True)
    return {
        "height": (at(skin, 1, True), at(jaw, 1, False), 1),
        "breadth": width(0.300),
        "depth": (at(eyes, 2, True), at(eyes, 2, False), 2),
        "jaw": width(0.217),
        "pupils": (eye, at(groups["right_eye"], 2, True), 0),
        "chin": (eye, at(jaw, 1, False), 1),
        "lips": (at(lips, 0, True), at(lips, 0, False), 0),
        "mouth": (eye, at(lips, 2, True), 1),
    }


def linear_fit(template, basis, groups, fit):
    """Approximate orthographic fit. The regularizer limits drift from mean anatomy."""
    height, width = fit["headHeightM"], fit["headWidthM"]
    targets = {
        "height": (height, 1.0),
        "breadth": (width, 0.8),
        "depth": (fit["faceDepthRatio"] * width, 0.25),
        "jaw": (fit["jawWidthRatio"] * width, 0.85),
    }
    if "pupils" in fit:
        targets["pupils"] = (fit["eyeDistanceRatio"] * width, 1.6)
        targets["chin"] = ((1 - fit["eyeRowRatio"]) * height, 1.3)
    if "lipWidthRatio" in fit:
        targets["lips"] = (fit["lipWidthRatio"] * width, 1.25)
        targets["mouth"] = ((fit["lipRowRatio"] - fit["eyeRowRatio"]) * height, 1.15)
    A, residuals = [], []
    for key, (i, j, axis) in anchors(template, groups).items():
        if key not in targets:
            continue
        target, weight = targets[key]
        A.append((basis[:, i, axis] - basis[:, j, axis]) * weight)
        residuals.append((target - (template[i, axis] - template[j, axis])) * weight)
    A = np.array(A, dtype=np.float64)
    # Solve the smaller dual system. Four mm of regularization avoids overfitting
    # hair volume, partial turns and noisy contours with 170 identity coefficients.
    solution = np.linalg.solve(A @ A.T + 0.004**2 * np.eye(len(A)), residuals)
    coeff = np.clip(A.T @ solution, -2.5, 2.5)
    return template + np.einsum("i,ijk->jk", coeff.astype(np.float32), basis)


def field(template, fitted, groups):
    """Smooth 3D displacement on a 9x9 facial grid relative to the eyes, Y up."""

    def normalized(v):
        origin = (v[groups["left_eye"]].mean(0) + v[groups["right_eye"]].mean(0)) / 2
        height = v[groups["skin_exterior"], 1].max() - v[groups["chin_region"], 1].min()
        if not 0.15 < height < 0.35:
            raise ValueError("GNM estimated a head outside the supported size range.")
        return (v - origin) / height

    reference = normalized(template)
    visible = groups["skin_exterior"] & (reference[:, 2] > -0.12)
    xy = reference[visible, :2]
    offsets = normalized(fitted)[visible] - reference[visible]
    deltas = []
    for y in np.linspace(0.36, -0.49, 9):
        for x in np.linspace(-0.34, 0.34, 9):
            weights = np.exp(-np.sum((xy - [x, y]) ** 2, axis=1) / (2 * 0.049**2))
            mean = weights @ offsets / max(1e-6, weights.sum())
            deltas.append(np.clip(mean, -0.028, 0.028).round(6).tolist())
    return {"cols": 9, "rows": 9, "deltas": deltas}


def refine(directory, fit, options, fitted=None):
    """Fit GNM locally, keeping the neutral topology separate from public assets."""
    path = options.gnm_model
    if options.gnm_source:
        if fitted is None:
            raise ValueError("Run the multiview fitter before transferring the fitted head.")
        if path is None:
            default = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "gnm/models"
            cache = Path(os.environ.get("GNM_CACHE_DIR") or default)
            path = cache / "v4_0/gnm_head.npz"
    with np.load(path, allow_pickle=False) as model:
        template = model["template_vertex_positions"]
        if template.shape != (17821, 3) or not np.isfinite(template).all():
            raise ValueError("Use Google GNM Head V4.")
        groups = dict(zip(model["vertex_group_names"], model["vertex_groups"] > 0.5))
        if not options.gnm_source:
            basis = model["vertex_identity_basis"]
            human = np.char.startswith(model["identity_names"], "head_")
            fitted = linear_fit(template, basis[human], groups, fit)
        fit["faceOffsets"] = field(template, fitted, groups)
        fit["method"] += "+turntable-gnm" if options.gnm_source else "+gnm-linear"
        if options.gnm_source:
            fit["turntableRevision"] = SOURCE_SHA
        # Coordinates and triangles are the neutral GNM diagnostic, not the rig.
        with (directory / "head.obj").open("w", encoding="ascii") as obj:
            obj.write("# Private neutral GNM diagnostic. Y up, metres.\n")
            np.savetxt(obj, fitted, fmt="v %.7f %.7f %.7f")
            np.savetxt(obj, model["triangles"] + 1, fmt="f %d %d %d")
    here = Path(__file__).resolve().parent
    for notice in (here / "GNM-NOTICE.txt", here.parent / "third-party/licenses/Apache-2.0.txt"):
        shutil.copyfile(notice, directory / notice.name)
