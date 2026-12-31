"""Extract an adult's private turntable job and fit the existing Companion rig."""

import argparse
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

ANGLES = tuple(range(0, 360, 45))
CLIPS = ("face", "body")
MAX_BYTES = 96 * 1024 * 1024


def number(value, minimum, maximum):
    return type(value) in (int, float) and minimum <= value <= maximum


def level_marks(marks, size):
    """Map source pixels to the same coordinate frame as PIL's rotated crop."""
    eyes = np.asarray(sorted([np.mean(marks[k], axis=0) for k in ("left", "right")],
                             key=lambda p: p[0])) * size
    middle = eyes.mean(axis=0)
    dx, dy = eyes[1] - eyes[0]
    theta = math.atan2(dy, dx)
    c, s = math.cos(theta), math.sin(theta)

    def rotate(points):
        pixels = np.asarray(points) * size
        return (pixels - middle) @ np.array([[c, -s], [s, c]]) + middle

    chin = rotate(marks["jaw"])[:, 1].max()
    lips = rotate(marks["lips"]) if marks.get("lips") else None
    return middle, math.degrees(theta), float(np.hypot(dx, dy)), chin, lips


def registration_marks(points):
    return {"left": points[:1], "right": points[1:2], "lips": points[2:4], "jaw": points[4:]}


def check_registration(root, job):
    path = root / "front.jpg"
    if "registration" not in job:
        if path.exists() or path.is_symlink():
            raise ValueError("Unexpected registration image.")
        return
    reg = job["registration"]
    if (not isinstance(reg, dict) or path.is_symlink() or not path.is_file()
            or not 0 < path.stat().st_size <= 4 * 1024 * 1024
            or not number(reg.get("seconds"), 0, 60)
            or not all(type(reg.get(k)) is int and 128 <= reg[k] <= 1440 for k in ("width", "height"))
            or hashlib.sha256(path.read_bytes()).hexdigest() != reg.get("sha256")):
        raise ValueError("The selected frame is missing or changed. Save a fresh ZIP.")
    with Image.open(path, formats=["JPEG"]) as image:
        if image.size != (reg["width"], reg["height"]) or image.getexif().get(274, 1) != 1:
            raise ValueError("The selected frame size or orientation changed.")
        size = image.size
    points = reg.get("points")
    if (not isinstance(points, list) or len(points) != 5
            or not all(isinstance(p, list) and len(p) == 2 and all(number(x, 0, 1) for x in p)
                       for p in points)):
        raise ValueError("Mark both pupils, both mouth corners and the chin.")
    middle, roll, distance, chin, lips = level_marks(registration_marks(points), size)
    if (points[0][0] >= points[1][0] or abs(roll) > 30 or not 0.1 < distance / size[0] < 0.58
            or not 0.2 * distance < lips[1, 0] - lips[0, 0] < 1.35 * distance
            or not middle[1] < min(lips[:, 1]) <= max(lips[:, 1]) < chin <= size[1]
            or abs(lips[1, 1] - lips[0, 1]) > distance * 0.35):
        raise ValueError("Check the order and position of the face marks.")


def load_job(root):
    manifest = root / "job.json"
    if manifest.is_symlink() or not manifest.is_file() or manifest.stat().st_size > 65536:
        raise ValueError("Choose a local job.json from Create yourself.")
    job = json.loads(manifest.read_text(encoding="utf-8"))
    if (
        not isinstance(job, dict)
        or job.get("format") != "companion.turntable"
        or type(job.get("version")) is not int
        or job["version"] != 1
    ):
        raise ValueError("Expected Companion turntable job v1.")
    if job.get("consent") is not True:
        raise ValueError("Confirm permission in Create yourself before processing.")
    if not number(job.get("heightMeters"), 1.2, 2.3):
        raise ValueError("Enter the subject's height in metres (1.2 to 2.3).")
    for color in ("hairColor", "outfitColor"):
        if color in job and not re.fullmatch(r"#[0-9a-fA-F]{6}", str(job[color])):
            raise ValueError("Choose a valid #RRGGBB color.")
    for key in CLIPS:
        if job.get(key) not in [key + ext for ext in (".mp4", ".mov", ".webm")]:
            raise ValueError(f"Use {key}.mp4, {key}.mov or {key}.webm.")
        path = root / job[key]
        if path.is_symlink() or not path.is_file() or not 0 < path.stat().st_size <= MAX_BYTES:
            raise ValueError(f"Missing, linked or oversized {key} video.")
    if (root / job["body"]).samefile(root / job["face"]):
        raise ValueError("Choose two different clips.")
    check_registration(root, job)
    return job


def local_video(path):
    # Force a container and disable network protocols. Never follow a playlist.
    demuxer = "matroska" if path.suffix == ".webm" else "mov"
    return ["-v", "error", "-protocol_whitelist", "file", "-f", demuxer]


def probe(path):
    cmd = [
        "ffprobe",
        *local_video(path),
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=width,height,duration:format=duration",
        "-of",
        "json",
        str(path),
    ]
    info = json.loads(subprocess.check_output(cmd, stderr=subprocess.PIPE, timeout=60))
    stream = next(iter(info.get("streams", [])), {})
    if not all(number(stream.get(dim), 128, 4096) for dim in ("width", "height")):
        raise ValueError(f"{path.name} needs a video with dimensions between 128 and 4096 pixels.")
    raw = stream.get("duration", info.get("format", {}).get("duration"))
    if raw in (None, "N/A"):
        # MediaRecorder WebM often omits the duration. Demux timestamps, never audio.
        meta = subprocess.check_output(
            [
                "ffprobe",
                *local_video(path),
                "-select_streams",
                "v:0",
                "-show_entries",
                "packet=pts_time",
                "-of",
                "csv=p=0",
                str(path),
            ],
            timeout=60,
            stderr=subprocess.PIPE,
        )
        times = sorted(float(x) for x in meta.splitlines() if x != b"N/A")
        raw = (times[-1] + float(np.median(np.diff(times)))) if len(times) >= 2 else 0
    duration = float(raw)
    if not 2 <= duration <= 60:
        raise ValueError(f"{path.name} must last 2 to 60 seconds. Aim for a 12-second turn.")
    return duration


def extract(path, directory, key):
    """Decode once, sampling the beginning of each eighth of the clip."""
    duration = probe(path)
    # Upward timestamp rounding keeps frame zero, including a short neutral hold.
    vf = (
        f"fps=fps=8/{duration:.8f}:start_time=0:round=up,"
        "scale=1440:1440:force_original_aspect_ratio=decrease"
    )
    cmd = [
        "ffmpeg",
        "-nostdin",
        *local_video(path),
        "-threads",
        "2",
        "-i",
        str(path),
        "-map",
        "0:v:0",
        "-an",
        "-sn",
        "-dn",
        "-frames:v",
        "8",
        "-filter_threads",
        "1",
        "-vf",
        vf,
        "-threads",
        "1",
        "-q:v",
        "2",
        "-start_number",
        "0",
        str(directory / "sample-%d.jpg"),
    ]
    subprocess.run(cmd, stderr=subprocess.PIPE, timeout=180, check=True)
    output = {}
    for i, angle in enumerate(ANGLES):
        sample = directory / f"sample-{i}.jpg"
        if not sample.exists():
            raise ValueError(f"Could not decode a complete turn in {path.name}.")
        dest = directory / f"{key}-{angle}.jpg"
        sample.rename(dest)
        with Image.open(dest) as image:
            output[key, angle] = image.convert("RGB")
    return output


def silhouette(image):
    """Foreground on a plain contrasting background. Ignore small border artifacts."""
    rgb = np.asarray(image, dtype=np.float32)
    width = image.width
    samples = np.concatenate([rgb[:, : width // 40], rgb[:, -width // 40 :]], axis=1)
    background = np.median(samples.reshape(-1, 3), axis=0)
    delta = np.linalg.norm(rgb - background, axis=2)
    mask = Image.fromarray(np.uint8(delta > 32) * 255).filter(ImageFilter.MedianFilter(5))
    return np.asarray(mask) > 0


def band(mask, start, end, *, contiguous=False):
    """Width of the central foreground span, in pixels."""
    row = mask[max(0, int(start)) : max(1, int(end))]
    columns = np.flatnonzero(row.sum(axis=0) > max(1, len(row) * 0.4))
    if contiguous and columns.size:
        # Exclude detached ponytails from the head-depth measurement.
        spans = np.split(columns, np.flatnonzero(np.diff(columns) > 2) + 1)
        columns = max(spans, key=len)
    return int(columns[-1] - columns[0] + 1) if columns.size else 0


def landmarks(front):
    if sys.platform != "darwin" or not shutil.which("swift"):
        return None
    try:
        script = Path(__file__).with_name("landmarks.swift")
        raw = subprocess.check_output(
            ["swift", str(script), str(front)], stderr=subprocess.PIPE, timeout=45
        )
        result = json.loads(raw)
        if all(result.get(k) for k in ("left", "right", "jaw")):
            return result
    except (subprocess.SubprocessError, ValueError, OSError):
        pass
    return None


def rgb_at(image, x, y, radius):
    pixels = np.asarray(image)
    x, y, r = int(x), int(y), max(1, int(radius))
    x, y = min(max(x, r), image.width - r), min(max(y, r), image.height - r)
    patch = pixels[y - r : y + r, x - r : x + r]
    return "#" + "".join(f"{int(v):02x}" for v in np.median(patch.reshape(-1, 3), axis=0))


def estimate(images, directory, job, projected=None):
    """Use the frontal contour, both profiles and the recorded standing height."""
    body = images["body", 0]
    face = images["face", 0]
    height = job["heightMeters"]
    warnings = []

    def thumb(key, angle):
        return np.asarray(images[key, angle].resize((48, 48)), dtype=np.float32)

    for key in CLIPS:
        front = thumb(key, 0)
        if max(np.abs(thumb(key, a) - front).mean() for a in (90, 180, 270)) < 2:
            warnings.append(
                f"Very little movement in the {key} video. Check that a full turn was captured."
            )
    pose = silhouette(body)
    rows = np.flatnonzero(pose.sum(axis=1) > body.width * 0.028)
    if not rows.size or rows[-1] - rows[0] < body.height * 0.4:
        raise ValueError("Body outline not found. Place the full body against a contrasting plain wall.")
    top, bottom = int(rows[0]), int(rows[-1])
    tall = bottom - top + 1
    cx = body.width / 2
    if top < 3 or bottom + 3 >= body.height:
        warnings.append("Check head and shoe framing. The body touches the image border.")
    shoulder = band(pose, top + 0.17 * tall, top + 0.21 * tall)
    head = band(pose, top + 0.042 * tall, top + 0.082 * tall)
    # A fixed upright camera is assumed. Constrain estimates when clothes or walls blend in.
    head_width = float(np.clip(head / tall * height, 0.126, 0.198))
    shoulders = float(np.clip(shoulder / tall * height, 0.30, 0.60))
    outline = silhouette(face)
    occupied = np.flatnonzero(outline.sum(axis=1) > face.width * 0.07)
    if not occupied.size:
        raise ValueError("Face outline not found. Keep the face in front of a plain wall.")
    y0 = int(occupied[0])
    y1 = min(face.height, y0 + round(face.height * 0.59))
    center = face.width / 2
    manual = job.get("registration")
    marks = (registration_marks(manual["points"]) if manual else
             projected or landmarks(directory / "face-0.jpg"))
    eyes = None
    if marks:
        middle, angle, distance, chin, lip = level_marks(marks, face.size)
        if abs(angle) <= 30 and 0.1 < distance / face.width < 0.58:
            leveled = Image.fromarray(outline).rotate(angle, center=tuple(middle))
            rows = np.flatnonzero(np.asarray(leveled).sum(axis=1) > face.width * 0.07)
            if rows.size and 0.29 < (chin - rows[0]) / face.height < 0.93 and chin <= face.height:
                eyes = middle
                center = middle[0]
                y0, y1 = int(rows[0]), round(chin)
                outline = np.asarray(leveled)
                face = face.rotate(angle, center=tuple(middle), resample=Image.Resampling.BICUBIC,
                                   fillcolor=face.getpixel((0, 0)))
    if eyes is None:
        if manual:
            raise ValueError("Check the chin and face outline or use a clearer front frame.")
        warnings.append(
            "No reliable eye landmarks. Using silhouette proportions without portrait projection."
        )
    head_px = max(1, y1 - y0)
    width = band(outline, y0 + 0.35 * head_px, y0 + 0.55 * head_px)
    width = float(np.clip(width, 0.60 * head_px, 0.90 * head_px))
    depth = np.median(
        [
            band(
                silhouette(images["face", angle]), y0 + 0.38 * head_px, y0 + 0.58 * head_px, contiguous=True
            )
            for angle in (90, 270)
        ]
    )
    jaw = band(outline, y0 + 0.83 * head_px, y0 + 0.87 * head_px)
    aspect = width / head_px
    metrics = {
        "heightM": height,
        "headHeightM": round(float(np.clip(head_width / aspect, 0.19, 0.27)), 5),
        "headWidthM": round(head_width, 5),
        "shoulderWidthM": round(shoulders, 5),
        "faceAspect": round(aspect, 4),
        "jawWidthRatio": round(float(np.clip(jaw / width, 0.53, 0.91)), 4),
        "faceDepthRatio": round(float(np.clip(depth / width, 0.95, 1.5)), 4),
        "skinColor": rgb_at(face, center - width * 0.22, y0 + 0.65 * head_px, 0.04 * width),
        "hairColor": job.get("hairColor", rgb_at(face, center, y0 + 0.06 * head_px, 0.025 * width)),
        "shirtColor": job.get(
            "outfitColor", rgb_at(body, cx + 0.065 * tall, top + 0.23 * tall, 0.02 * tall)
        ),
        "pantsColor": rgb_at(body, cx - 0.05 * tall, top + 0.57 * tall, 0.02 * tall),
        "warnings": warnings,
        "method": ("silhouette" if eyes is None else "silhouette+manual" if manual else
                   "silhouette+projection" if projected else "silhouette+vision"),
    }
    # Estimate the fitted garment width independently from hands and sleeves.
    for name, fraction in (("waistWidthM", 0.39), ("hipWidthM", 0.46)):
        y = top + fraction * tall
        torso = band(pose, y - 0.007 * tall, y + 0.007 * tall, contiguous=True)
        width_m = torso * height / tall
        if 0.17 < width_m < min(0.57, shoulders * 1.18):
            metrics[name] = round(width_m, 5)
    # The head videos can crop a ponytail. Use both wider body views and count
    # only separated locks beside the main head, with a bound on disagreement.
    extra = []
    pixels = tall * metrics["headHeightM"] / height
    for angle in (90, 270):
        side = silhouette(images["body", angle])
        y0_side, y1_side = top + 0.68 * pixels, top + 0.73 * pixels
        solid = band(side, y0_side, y1_side, contiguous=True)
        span = band(side, y0_side, y1_side)
        if 0.36 * pixels < solid < 1.3 * pixels:
            extra.append((span - solid) / pixels)
    if len(extra) == 2 and max(extra) - min(extra) < 0.12:
        metrics["tailLengthRatio"] = round(min(0.60, sum(extra) / 2), 4)
    if "outfitColor" in job:
        metrics["outfitColor"] = job["outfitColor"]
    if eyes is not None:
        half = distance / 2
        metrics["eyeRowRatio"] = round(float((middle[1] - y0) / head_px), 5)
        metrics["pupils"] = [
            [round(0.5 + float(x) / head_px, 5), metrics["eyeRowRatio"]] for x in (-half, half)
        ]
        metrics["eyeDistanceRatio"] = round(float(np.clip(2 * half / width, 0.32, 0.52)), 4)
        if lip is not None:
            metrics["lipWidthRatio"] = round(float(np.ptp(lip[:, 0]) / width), 5)
            metrics["lipRowRatio"] = round(float((lip[:, 1].mean() - y0) / head_px), 5)
    left = round(center - head_px / 2)
    crop = face.crop((left, y0, left + head_px, y1))
    crop.resize((512, 512), Image.Resampling.LANCZOS).save(directory / "face.jpg", quality=96)
    return metrics


def normalized_mask(shot):
    """Return a centered, uniformly scaled silhouette if its backdrop is plausible."""
    scaled = ImageOps.contain(shot, (192, 256))
    mask = silhouette(scaled)
    if not 0.02 <= mask.mean() <= 0.88 or mask[:5].mean() > 0.33:
        return None
    fg = Image.fromarray(mask)
    crop = fg.crop(fg.getbbox())
    if crop.height < 0.35 * scaled.height:
        return None
    w = round(160 * crop.width / crop.height)
    if not 1 < w <= 256:
        return None
    result = Image.new("1", (256, 160))
    result.paste(crop.resize((w, 160), Image.Resampling.NEAREST), ((256 - w) // 2, 0))
    return np.asarray(result)


def overlap(first, second):
    if first is None or second is None:
        return None
    return round(float((first & second).sum() / (first | second).sum()), 4)


def sheet(directory, renders=None):
    """Pair real and synthetic angles without cropping, stretching or mirroring."""
    columns = 8
    row_height = 246
    width = 196
    total = len(CLIPS) * (2 if renders else 1)
    image = Image.new("RGB", (width * columns + 40, 98 + total * row_height), "#103b3b")
    draw = ImageDraw.Draw(image)

    def font(size):
        try:
            return ImageFont.load_default(size=size)
        except TypeError:
            return ImageFont.load_default()

    draw.text(
        (24, 12),
        "Companion Avatar Studio   /   Private turntable comparison",
        fill="#f0f6ee",
        font=font(25),
    )
    draw.text(
        (24, 47),
        "Approximate angles from elapsed time. Review rotation, framing, silhouette and expression before use.",
        fill="#b8e6d9",
        font=font(17),
    )
    for col, angle in enumerate(ANGLES):
        draw.text((24 + width * col, 73), f"{angle} degrees", fill="#faca73", font=font(16))
    row = 0
    summary = {
        "method": "Centered silhouette IoU after uniform height normalization",
        "scope": "Framing check only. Angles assume even turns. Null means an unreliable mask.",
        "views": [],
    }
    reference = {}
    for key in CLIPS:
        for folder, label in (
            [(directory, "Capture"), (renders, "Avatar")] if renders else [(directory, "Capture")]
        ):
            y = 102 + row * row_height
            draw.text((24, y), f"{label}   /   {key}", fill="#f8ffef", font=font(16))
            for col, angle in enumerate(ANGLES):
                path = folder / f"{key}-{angle}.jpg"
                if not path.is_file() or path.is_symlink():
                    raise ValueError(f"Missing comparison frame {path.name}.")
                with Image.open(path) as src:
                    if src.width * src.height > 16_777_216:
                        raise ValueError("Comparison frame too large.")
                    shot = ImageOps.contain(src.convert("RGB"), (width - 7, row_height - 33))
                    if renders:
                        mask = normalized_mask(shot)
                        if label == "Capture":
                            reference[angle] = mask
                        else:
                            value = overlap(reference[angle], mask)
                            summary["views"].append({"clip": key, "angle": angle, "iou": value})
                    x = 20 + width * col + (width - shot.width) // 2
                    image.paste(shot, (x, y + 23))
            row += 1
    with tempfile.NamedTemporaryFile(dir=directory, delete=False) as target:
        image.save(target, format="JPEG", quality=92)
    os.replace(target.name, directory / "comparison.jpg")
    if renders:
        with tempfile.NamedTemporaryFile(mode="w", dir=directory, delete=False) as report:
            json.dump(summary, report, indent=2, allow_nan=False)
        os.replace(report.name, directory / "comparison.json")


def prepare(root, options):
    job = load_job(root)
    dest = root / "fit"
    if options.renders:
        if dest.is_symlink() or not (dest / "fit.json").is_file():
            raise ValueError("Prepare the job before adding comparison renders.")
        sheet(dest, options.renders)
        return dest
    if dest.exists() or dest.is_symlink():
        raise ValueError("Preserve this fit. Use a new job folder for another run.")
    if options.gnm_model and options.gnm_source:
        raise ValueError("Choose a local GNM model or the upstream optimizer.")
    if bool(options.gnm_source) != bool(options.gnm_python):
        raise ValueError("Supply both --gnm-source and --gnm-python.")
    with tempfile.TemporaryDirectory(prefix=".prepare-", dir=root) as tmp:
        directory = Path(tmp)
        angles = {}
        for key in CLIPS:
            angles.update(extract(root / job[key], directory, key))
        if "registration" in job:
            # Use the exact browser-decoded pixels, including in the optional multiview fit.
            # All views share a single camera scale (including the focal length).
            # Video and canvas resampling may differ by one rounding pixel.
            reference = angles["face", 0]
            reg = job["registration"]
            if abs(reg["width"] - reference.width) > 1 or abs(reg["height"] - reference.height) > 1:
                raise ValueError("The selected frame does not match the face clip. Save a fresh ZIP.")
            chosen = directory / "face-0.jpg"
            shutil.copyfile(root / "front.jpg", chosen)
            with Image.open(chosen, formats=["JPEG"]) as image:
                angles["face", 0] = image.convert("RGB")
        metrics = estimate(angles, directory, job)
        if options.gnm_source or options.gnm_model:
            from turntable_gnm import refine, upstream

            neutral = None
            if options.gnm_source:
                neutral, projected = upstream(directory, angles, options)
                if projected and "pupils" not in metrics:
                    metrics = estimate(angles, directory, job, projected=projected)
            refine(directory, metrics, options, neutral)
        sheet(directory)
        (directory / "fit.json").write_text(json.dumps(metrics, indent=2, allow_nan=False) + "\n")
        directory.rename(dest)
    return dest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job_dir", type=Path)
    parser.add_argument("--renders", type=Path, help="Add a comparison to an existing fit.")
    parser.add_argument(
        "--gnm-model", type=Path, help="Local GNM v4_0/gnm_head.npz for lightweight proportion fitting."
    )
    parser.add_argument("--gnm-source", type=Path, help="Pinned Turntable Person checkout.")
    parser.add_argument("--gnm-python", type=Path, help="Dedicated GNM Python executable.")
    parser.add_argument(
        "--focal-px", type=float, default=0, help="Focal length at 1440px long edge. 0 uses GNM."
    )
    parser.add_argument("--steps", type=int, default=2000)
    opts = parser.parse_args()
    os.umask(0o077)
    try:
        result = prepare(opts.job_dir.resolve(strict=True), opts)
    except (KeyError, ValueError, OSError, subprocess.SubprocessError) as error:
        parser.exit(1, f"Turntable preparation failed. {error}\n")
    print(result / "comparison.jpg")


if __name__ == "__main__":
    main()
