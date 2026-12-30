"""Studio offline portrait compiler. All geometry in metres, +Y up, +Z toward viewer.

A single frontal crop is a textured face shell. A scan supplies its own geometry.
These two modes make a procedural CF2 rig. Only LAM imports authored expressions.
"""
import io
import math
import re
import struct

import numpy as np
from PIL import Image, ImageOps

from convert import MAX_COUNT, check, convert, sparse_face

POINT = np.dtype([("p", "<3f4"), ("s", "<3f4"), ("color", "4u1"), ("q", "4u1")])
EYE_Y = 1.67
MOUTH_Y = EYE_Y - 0.24 * 0.27
STEP = 0.00115


def unit(x):
    return np.clip(x, 0, 1)


def photo(data, limits):
    with Image.open(io.BytesIO(data), formats=("PNG", "JPEG")) as original:
        side, height = original.size
        check(128 <= side == height <= 4096 and not getattr(original, "is_animated", False), "Expected one square image")
        image = ImageOps.exif_transpose(original).convert("RGBA")
    # Downsample before clipping the oval so the final density is independent of the source.
    rgba = np.asarray(image.resize((214, 234), Image.Resampling.LANCZOS))
    v, u = np.mgrid[0:234, 0:214]
    x = ((u + 0.5) / 214 - 0.5) * 0.246
    y = EYE_Y + (0.43 - (v + 0.5) / 234) * 0.27
    # A tapered jaw, nose bridge and sockets give mild parallax inside the portrait cone.
    width = 0.093 - 0.014 * unit((1.655 - y) / 0.075)
    r2 = (x / width) ** 2 + ((y - 1.665) / 0.119) ** 2
    throat = (np.abs(x) < 0.040) & (y < 1.58) & (y > 1.52)
    valid = ((r2 < 1) | throat) & (rgba[:, :, 3] > 16)
    check(np.count_nonzero(valid) > 4000, "Portrait needs an opaque face")
    x, y = x[valid], y[valid]
    z = 0.088 * np.sqrt(unit(1 - r2[valid]))
    z += 0.021 * np.exp(-(x / 0.013) ** 2 - ((y - 1.637) / 0.027) ** 2)
    z -= 0.006 * np.exp(-((np.abs(x) - 0.032) / 0.018) ** 2 - ((y - EYE_Y) / 0.014) ** 2)
    z = np.where(throat[valid], np.maximum(z, 0.03 * np.sqrt(unit(1 - (x / 0.04) ** 2))), z)
    rows = np.zeros(x.size, POINT)
    rows["p"] = np.column_stack((x, y, z))
    rows["s"] = (0.00083, 0.00083, 0.0013)
    rows["q"] = (255, 128, 128, 128)
    rows["color"] = rgba[valid]
    limits.append("Estimated front shell. No back, teeth or inferred identity geometry.")
    return rows


def ply_rows(data):
    end = re.search(rb"^end_header\r?\n", data[:16384], re.M)
    check(end is not None, "Missing PLY header")
    lines = data[:end.start()].decode("ascii").splitlines()
    check(lines[:2] == ["ply", "format binary_little_endian 1.0"], "Expected binary little-endian PLY")
    fields = {}
    count = 0
    for line in lines[2:]:
        if line.startswith(("comment ", "obj_info ")):
            continue
        if re.fullmatch(r"element vertex [0-9]{1,7}", line) and not count:
            count = int(line.split()[-1])
            check(256 <= count <= 1000000, "Unsupported scan count")
            continue
        m = re.fullmatch(r"property (float|float32|uchar|uint8) ([A-Za-z0-9_]+)", line)
        check(count and m and m[2] not in fields and len(fields) < 96, "Unexpected PLY layout")
        fields[m[2]] = "<f4" if m[1].startswith("float") else "u1"
    dtype = np.dtype(list(fields.items()))
    check(count and end.end() + dtype.itemsize * count == len(data), "PLY length mismatch")
    check(all(fields.get(k) == "<f4" for k in "xyz"), "Missing point coordinates")
    return np.frombuffer(data, offset=end.end(), dtype=dtype)


def scan(data, limits):
    vertices = ply_rows(data)
    fields = set(vertices.dtype.names)

    def matrix(keys):
        check(set(keys) <= fields, "Missing scan channels")
        values = np.column_stack([vertices[key] for key in keys]).astype(np.float64)
        check(np.isfinite(values).all(), "Non-finite scan values")
        return values

    xyz = matrix("xyz")
    check(np.max(np.abs(xyz)) < 1e6, "Invalid scan coordinates")
    # Fit the central 99% of a cropped head to a canonical height. Uniform scale
    # retains the scanned aspect ratio and orientation of the covariance ellipsoids.
    lo, hi = np.percentile(xyz, [0.5, 99.5], axis=0)
    extent = hi - lo
    check(extent[1] > 0.000001 and 0.4 <= extent[0] / extent[1] <= 1.35,
          "Expected a head crop in upright coordinates")
    factor = 0.234 / extent[1]
    xyz = (xyz - (hi + lo) / 2) * factor + [0, 1.665, 0]
    rows = np.empty(len(vertices), POINT)
    rows["p"] = xyz
    if "f_dc_0" in fields:
        rgb = matrix(["f_dc_0", "f_dc_1", "f_dc_2"])
        scales = matrix(["scale_0", "scale_1", "scale_2"])
        opacity = matrix(["opacity"])[:, 0]
        rotations = matrix(["rot_0", "rot_1", "rot_2", "rot_3"])
        norm = np.linalg.norm(rotations, axis=1)
        check(np.min(norm) > 1e-9, "Invalid quaternion")
        rows["color"][:, :3] = np.rint(unit(0.5 + 0.2820947918 * rgb) * 255)
        rows["color"][:, 3] = np.rint(255 / (1 + np.exp(-np.clip(opacity, -40, 40))))
        rows["s"] = np.clip(factor * np.exp(np.clip(scales, -40, 10)), 0.0002, 0.008)
        rows["q"] = np.rint(np.clip(128 + 128 * rotations / norm[:, None], 0, 255))
        limits.append("Uses the DC color of the scan. Higher spherical harmonics are omitted.")
    else:
        names = ["red", "green", "blue"]
        check(all(k in fields and vertices.dtype[k] == np.uint8 for k in names), "Expected RGB bytes")
        rows["color"][:, :3] = matrix(names)
        rows["color"][:, 3] = 255
        rows["s"] = STEP
        rows["q"] = (255, 128, 128, 128)
        limits.append("RGB point cloud. Gaussian footprints are estimated.")
    # Cull outliers before voxel selection. Keep the strongest sample in each cell.
    keep = (np.abs(xyz - [0, 1.665, 0]) < [0.155, 0.150, 0.170]).all(1) & (rows["color"][:, 3] >= 8)
    rows = rows[keep]
    check(len(rows) >= 256, "Insufficient valid scan points")
    if len(rows) > MAX_COUNT:
        score = rows["color"][:, 3] * np.mean(rows["s"], axis=1)
        priority = np.argsort(-score, kind="stable")
        rows = rows[priority]
        width = STEP
        for _ in range(20):
            bins = np.floor((rows["p"] - [0, 1.665, 0]) / width).astype(np.int64) + 512
            keys = bins[:, 0] + 1024 * (bins[:, 1] + 1024 * bins[:, 2])
            _, selected = np.unique(keys, return_index=True)
            if len(selected) <= MAX_COUNT:
                break
            width *= 1.16
        check(256 <= len(selected) <= MAX_COUNT, "Unable to reduce scan")
        rows = rows[selected]
        rows["s"] = np.maximum(rows["s"], width * 0.51)
        limits.append("Voxel reduction can soften small features. Check the eyes and lips.")
    return rows


def calibrate(rows, strength, neck):
    # Estimate a broad incident-light gradient from robust cheek samples. Limit
    # compensation to preserve local highlights and never change geometry/opacity.
    x, y, z = rows["p"].T
    rgb = rows["color"][:, :3]
    linear = (rgb.astype(float) / 255) ** 2.2
    front = (z > np.median(z) - 0.006) & (rows["color"][:, 3] > 64)
    cheek = front & (np.abs(y - 1.635) < 0.015) & (np.abs(x) > 0.018) & (np.abs(x) < 0.057)
    left, right = cheek & (x < 0), cheek & (x > 0)
    result = {"cheekSamples": [int(left.sum()), int(right.sum())], "lightingApplied": False,
              "neckApplied": False}
    if min(left.sum(), right.sum()) >= 12:
        luma = linear @ np.array([0.2126, 0.7152, 0.0722])
        a, b = np.median(luma[left]), np.median(luma[right])
        if min(a, b) > 0.01:
            slope = np.clip(math.log(b / a) / 2, -0.32, 0.32)
            result["cheekLumaGapBefore"] = round(float(abs(b - a)), 6)
            if strength:
                blend = np.clip(x / 0.0375, -1.25, 1.25) * unit((z + 0.008) / 0.04)
                linear *= np.exp(-strength * slope * blend[:, None])
                result["lightingApplied"] = True
    # Shift only the low-frequency tint of the lower neck, leaving jaw, lips
    # and the highlights/shadows of the captured surface intact.
    seam = (y < 1.565) & (np.abs(x) < 0.046) & (rows["color"][:, 3] > 64)
    if neck and seam.sum() >= 10:
        target = (np.array(list(bytes.fromhex(neck[1:]))) / 255) ** 2.2
        current = np.median(linear[seam], axis=0)
        shift = np.clip(target - current, -0.32, 0.32)
        blend = unit((1.569 - y) / 0.026) * unit((0.05 - np.abs(x)) / 0.012)
        linear += blend[:, None] * shift
        result["neckApplied"] = True
        result["neckSamples"] = int(seam.sum())
    if result["lightingApplied"] or result["neckApplied"]:
        rgb[:] = np.rint(255 * unit(linear) ** (1/2.2))
    if "cheekLumaGapBefore" in result:
        end = ((rgb.astype(float) / 255) ** 2.2) @ np.array([0.2126, 0.7152, 0.0722])
        result["cheekLumaGapAfter"] = round(float(abs(np.median(end[left]) - np.median(end[right]))), 6)
    return result


def author_motion(rows, xp):
    # The same array operations run on NumPy or the selected CUDA device.
    x, y, z = xp.asarray(rows["p"].copy()).T
    out = xp.zeros((12, len(rows), 3), dtype=xp.float32)
    front = xp.clip((z + 0.005) / 0.035, 0, 1)
    side = xp.clip(x / 0.022, -1, 1)
    dy = y - MOUTH_Y
    lower = xp.clip((0.002 - dy) / 0.004, 0, 1)
    lips = front * xp.exp(-((x / 0.030) ** 4 + (dy / 0.012) ** 2))
    chin = front * xp.exp(-((x / 0.048) ** 4 + ((dy + 0.016) / 0.037) ** 4))
    lid_y = y - EYE_Y
    eye_x = xp.abs(x) - 0.032
    lids = front * xp.exp(-((eye_x / 0.016) ** 4 + (lid_y / 0.009) ** 2))
    iris = front * xp.exp(-((eye_x / 0.006) ** 2 + (lid_y / 0.006) ** 2))
    out[0, :, 1] = -0.035 * lower * chin
    out[0, :, 2] = -0.005 * lower * chin
    out[1, :, 1] = -1.55 * lid_y * lids
    out[1, :, 2] = -0.004 * iris
    out[2, :, 0] = 0.004 * side * lips
    out[2, :, 1] = 0.009 * side ** 2 * lips
    out[3, :, 1] = -1.7 * dy * lips
    out[4, :, 0] = -0.007 * side * lips
    out[4, :, 2] = 0.008 * lips
    out[5, :, 0] = -0.012 * side * lips
    out[5, :, 2] = 0.012 * lips
    out[6, :, 0] = 0.010 * side * lips
    out[7, :, 1] = 0.004 * lower * lips
    out[7, :, 2] = -0.005 * lower * lips
    out[8, :, 0], out[9, :, 0] = 0.004 * iris, -0.004 * iris
    out[10, :, 1], out[11, :, 1] = 0.003 * iris, -0.003 * iris
    out[xp.abs(out) < 1e-5] = 0
    dense = out if xp is np else xp.asnumpy(out)
    check(all(np.any(a) for a in dense), "No front-facing eye or mouth samples, check orientation and crop")
    return sparse_face(dense.astype("<f4", copy=False).tobytes(), len(rows))


def validate_motion(face, count):
    check(face[:4] == b"CF2\xff" and struct.unpack_from("<I", face, 4)[0] == count,
          "Expected 12-channel expression data")
    sizes, offset = [], 8
    for _ in range(12):
        length = struct.unpack_from("<I", face, offset)[0]
        check(length <= count, "Invalid expression count")
        offset += 4
        indices = np.frombuffer(face, dtype=[("index", "<u2"), ("delta", "<3f4")], count=length, offset=offset)
        check(np.all(indices["index"][1:] > indices["index"][:-1]) and
              np.all(indices["index"] < count) and np.all(np.abs(indices["delta"]) <= 0.25),
              "Expression outside bounds")
        sizes.append(int(length))
        offset += length * 14
    check(offset == len(face), "Trailing expression bytes")
    return sizes


def build_head(job, data, backend):
    limits = []
    source = job["source"]
    if source == "lam":
        check(backend == "cpu", "LAM preserves authored motion and only uses the CPU")
        points, motion = convert(data)
        rows = np.frombuffer(points, POINT).copy()
        limits.append("Authored LAM movements retained. Review facial articulation before use.")
    else:
        rows = (photo if source == "photo" else scan)(data, limits)
        xp = np
        if backend == "cuda":
            import cupy as xp
            check(xp.cuda.runtime.getDeviceCount() > 0, "CUDA device required")
        motion = author_motion(rows, xp)
        limits.append("Procedural rig uses canonical landmarks. Test the eyes and lips before sharing.")
    check(0 < len(rows) <= MAX_COUNT and np.all(np.abs(rows["p"]) < 1e6)
          and np.all((rows["s"] >= 0) & (rows["s"] <= 1e5)), "Invalid geometry")
    sizes = validate_motion(motion, len(rows))
    calibration = calibrate(rows, job["lighting"], job.get("neck"))
    if not calibration["lightingApplied"] and job["lighting"]:
        limits.append("Too few reliable cheek samples. Lighting kept unchanged.")
    if not calibration["neckApplied"] and job.get("neck"):
        limits.append("No reliable neck samples. Inspect the head crop.")
    return rows.tobytes(), motion, {"points": len(rows), "rowsPerExpression": sizes,
                                      "adjustments": calibration, "review": limits}
