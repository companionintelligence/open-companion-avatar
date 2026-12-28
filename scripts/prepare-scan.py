"""Register a circular multi-height array of photographs and make one view per column.
Use a level ring of portrait subjects with overlapping frames, constant intrinsics
and equal angular spacing. All camera and feature data stays in the work folder.
"""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np
import pycolmap as p


def register(source, work):
    output = work / "cameras"
    db = work / "calibrate.db"
    output.mkdir(exist_ok=True, parents=True)
    if db.exists():
        raise ValueError("Choose an empty work directory, or pass --model for a saved calibration.")
    options = p.FeatureExtractionOptions(num_threads=7, max_image_size=1620)
    options.sift.max_num_features = 3400
    p.extract_features(str(db), str(source), camera_mode=p.CameraMode.SINGLE,
                       reader_options=p.ImageReaderOptions(default_focal_length_factor=.86),
                       extraction_options=options, device=p.Device.cpu)
    p.match_exhaustive(str(db), matching_options=p.FeatureMatchingOptions(num_threads=10), device=p.Device.cpu)
    opt = p.IncrementalPipelineOptions(num_threads=6)
    opt.ba_refine_principal_point = True
    models = p.incremental_mapping(str(db), str(source), str(output), options=opt)
    if not models:
        raise ValueError("Alignment failed. Use overlapping sharp photos of the same pose.")
    return max(models.values(), key=lambda model: model.num_reg_images())


def unit(vector):
    return vector / np.linalg.norm(vector)


def stitch(source, column, images, rotations, centers, origin, right, up, forward, args):
    # Reproject each stack onto a common tangent plane. Rays near horizontal
    # have the least parallax. Feather only narrow overlaps to retain detail.
    h, w = args.height, 3 * args.height // 4
    x = (np.arange(w, dtype=np.float32)[None, :] - w / 2) * args.span / h
    y = (h / 2 - np.arange(h, dtype=np.float32)[:, None]) * args.span / h + args.center
    total = np.zeros((h, w), np.float32)
    color = np.zeros((h, w, 3), np.float32)
    for i in column:
        im = images[i]
        if im.camera.model.name != 'SIMPLE_RADIAL':
            raise ValueError("Expected a SIMPLE_RADIAL calibration.")
        path = (source / im.name).resolve()
        if not path.is_relative_to(source.resolve()):
            raise ValueError("Unexpected path in camera model.")
        pic = cv2.imread(str(path), cv2.IMREAD_COLOR | cv2.IMREAD_IGNORE_ORIENTATION)
        if pic is None or pic.shape[:2] != (im.camera.height, im.camera.width):
            raise ValueError(f"Missing or resized source {im.name}")
        f, cx, cy, k = im.camera.params.astype(np.float32)
        cols = rotations[i] @ np.stack([right, up, origin + forward * args.depth - centers[i]], axis=1)
        a, b, z = (ax * x + ay * y + offset for ax, ay, offset in cols.astype(np.float32))
        u, v = a / z, b / z
        scale = f * (1 + k * (u * u + v * v))
        u, v = u * scale + cx, v * scale + cy
        sample = cv2.remap(pic, u, v, cv2.INTER_LINEAR)
        border = np.minimum(np.minimum(u, pic.shape[1] - 1 - u), np.minimum(v, pic.shape[0] - 1 - v))
        weight = np.clip(border / 100, 0, 1) * np.exp(-80 * (y - up @ (centers[i] - origin)) ** 2)
        color += sample * weight[:, :, None]
        total += weight
    if np.mean(total > 0) < .85:
        raise ValueError("Little overlap in this column. Check angle count, span and centering.")
    return np.clip(color / np.maximum(total[:, :, None], 1e-20), 0, 255).astype(np.uint8)


def prepare(args):
    model = p.Reconstruction(str(args.model)) if args.model else register(args.source, args.work)
    images = list(model.images.values())
    front = [i for i, im in enumerate(images) if im.name == args.front]
    if not front:
        raise ValueError("No registered camera matches --front.")
    rotations = np.stack([i.cam_from_world().rotation.matrix() for i in images])
    centers = np.array([i.projection_center() for i in images])
    up = unit(-rotations[:, 1].mean(axis=0))
    centers -= centers.mean(axis=0)
    z = centers[front[0]]
    forward = unit(z - up * (up @ z))
    right = np.cross(up, forward)
    radius = np.hypot(centers @ right, centers @ forward).mean()
    centers /= radius
    origin = args.offset[0] * right + args.offset[1] * forward
    angles = np.arctan2(centers @ right, centers @ forward)
    columns = np.rint(angles * args.views / (2 * np.pi)).astype(int) % args.views
    args.output.mkdir(exist_ok=True, parents=True)
    if any(args.output.glob("*.jpg")):
        raise ValueError("Use a fresh output directory.")
    report = dict(registered=len(images), features=model.num_points3D(),
                  mean_error_px=model.compute_mean_reprojection_error(), views=[])
    for j in range(args.views):
        column = np.where(columns == j)[0]
        if not len(column):
            raise ValueError(f"No cameras in column {j}. Check --views.")
        angle = j * 2 * np.pi / args.views
        c, s = np.cos(angle), np.sin(angle)
        view = stitch(args.source, column, images, rotations, centers, origin, c * right - s * forward,
                      up, c * forward + s * right, args)
        if not cv2.imwrite(str(args.output / f"{j:02}.jpg"), view, [cv2.IMWRITE_JPEG_QUALITY, 97]):
            raise OSError("Could not write output.")
        report["views"].append([images[i].name for i in column])
    (args.output / "registration.json").write_text(json.dumps(report, indent=2))
    print(model.summary())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--height", type=int, choices=[1280, 1920, 2560], default=1280,
                        help="Height of each stacked view in pixels. Use 2560 to retain close detail.")
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    cache = parser.add_mutually_exclusive_group(required=True)
    cache.add_argument("--work", type=Path, help="New local calibration directory")
    cache.add_argument("--model", type=Path, help="Reuse a COLMAP sparse model from this capture")
    parser.add_argument("--front", required=True, help="Filename of a camera facing the subject")
    parser.add_argument("--views", type=int, default=16, choices=range(8, 25))
    parser.add_argument("--span", type=float, default=1.7, help="Image height in camera radii")
    parser.add_argument("--center", type=float, default=0, help="Vertical center in camera radii")
    parser.add_argument("--offset", nargs=2, type=float, default=(0., 0.), help="Subject X Z in camera radii")
    parser.add_argument("--depth", type=float, default=.065, help="Tangent plane depth in camera radii")
    prepare(parser.parse_args())
