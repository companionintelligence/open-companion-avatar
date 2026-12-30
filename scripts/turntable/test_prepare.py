"""Run with python3 -B -m unittest discover -s scripts/turntable."""

import json
import os
import subprocess
import tempfile
import unittest
from argparse import Namespace
from pathlib import Path
from unittest.mock import patch

import numpy as np
from PIL import Image, ImageDraw

import prepare
import turntable_gnm


def job_args(**kw):
    return Namespace(
        **dict(
            {
                "renders": None,
                "gnm_model": None,
                "gnm_source": None,
                "gnm_python": None,
                "focal_px": 0,
                "steps": 100,
            },
            **kw,
        )
    )


def fixture(root, kind, ext, live=False):
    # Primitive color bars stand in for an upright silhouette. No biometric test data.
    args = [
        "ffmpeg",
        "-v",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        "192x256",
        "-r",
        "4",
        "-i",
        "pipe:0",
        "-an",
        "-threads",
        "1",
    ]
    if ext == "webm":
        args += ["-c:v", "libvpx-vp9", "-deadline", "realtime"]
        if live:
            args += ["-live", "1"]
    else:
        args += ["-c:v", "mpeg4", "-pix_fmt", "yuv420p"]
    frames = []
    for i in range(8):
        frame = Image.new("RGB", (192, 256), "#dddddd")
        pen = ImageDraw.Draw(frame)
        if kind == "body":
            pen.rectangle((86, 12, 106, 43), "#998877")
            pen.rectangle((69, 44, 123, 140), "#174256")
            pen.rectangle((77, 141, 115, 244), "#444444")
        else:
            pen.ellipse((41, 18, 151, 168), "#926844")
        pen.rectangle((87, 63, 105, 82), (10 + i * 22, 48, 74))
        frames.append(frame.tobytes())
    subprocess.run(args + [str(root / f"{kind}.{ext}")], check=True, input=b"".join(frames), timeout=90)


class Turntable(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.job = {
            "format": "companion.turntable",
            "version": 1,
            "consent": True,
            "face": "face.mp4",
            "body": "body.webm",
            "heightMeters": 1.74,
            "hairColor": "#442225",
            "outfitColor": "#158275",
        }

    def save(self, **edits):
        (self.root / "job.json").write_text(json.dumps({**self.job, **edits}))

    def test_reject_before_decode(self):
        for name in ("face.mp4", "body.webm"):
            (self.root / name).write_bytes(b"stub")
        for wrong in (
            {"consent": False},
            {"consent": 1},
            {"heightMeters": 2.4},
            {"version": True},
            {"outfitColor": "#abc"},
            {"face": "../face.mp4"},
            {"face": "body.webm"},
            {"version": 2},
        ):
            self.save(**wrong)
            with self.assertRaises(ValueError):
                prepare.load_job(self.root)
        self.save()
        (self.root / "body.webm").unlink()
        (self.root / "body.webm").symlink_to(self.root / "face.mp4")
        with self.assertRaises(ValueError):
            prepare.load_job(self.root)

    def test_real_decoder_and_sheet(self):
        self.save()
        fixture(self.root, "face", "mp4")
        fixture(self.root, "body", "webm", live=True)
        with patch("prepare.landmarks", return_value=None):
            out = prepare.prepare(self.root, job_args())
        fit = json.loads((out / "fit.json").read_text())
        self.assertEqual(fit["method"], "silhouette")
        self.assertEqual(fit["shirtColor"], "#158275")
        self.assertEqual(fit["hairColor"], "#442225")
        self.assertEqual(fit["heightM"], 1.74)
        self.assertNotIn("pupils", fit)
        self.assertLess(fit["headWidthM"], fit["shoulderWidthM"])
        reds = []
        for angle in prepare.ANGLES:
            with Image.open(out / f"face-{angle}.jpg") as face:
                reds.append(face.getpixel((540, 405))[0])
        self.assertTrue(all(b > a for a, b in zip(reds, reds[1:])), reds)
        with Image.open(out / "comparison.jpg") as sheet:
            initial = sheet.height
        with self.assertRaises(ValueError):
            prepare.prepare(self.root, job_args())
        with self.assertRaises(ValueError):
            prepare.prepare(self.root, job_args(renders=self.root))
        prepare.prepare(self.root, job_args(renders=out))
        with Image.open(out / "comparison.jpg") as sheet:
            self.assertGreater(sheet.height, initial)
        metrics = json.loads((out / "comparison.json").read_text())
        self.assertEqual(len(metrics["views"]), 16)
        self.assertTrue(all(v["iou"] == 1 for v in metrics["views"]))
        empty = Image.new("RGB", (128, 160), "white")
        self.assertIsNone(prepare.normalized_mask(empty))
        self.assertIsNone(prepare.overlap(None, None))

    def test_mov(self):
        fixture(self.root, "body", "mov")
        self.assertAlmostEqual(prepare.probe(self.root / "body.mov"), 2)

    def test_landmark_transfer(self):
        shots = {}
        for key in prepare.CLIPS:
            for angle in prepare.ANGLES:
                img = Image.new("RGB", (300, 400), "white")
                ImageDraw.Draw(img).ellipse((65, 30, 235, 351), fill="#887760")
                shots[key, angle] = img
        marks = {
            "jaw": [[0.5, 0.7]],
            "left": [[0.4, 0.39]],
            "right": [[0.6, 0.39]],
            "lips": [[0.42, 0.57], [0.58, 0.57]],
        }
        with patch("prepare.landmarks", return_value=marks):
            fit = prepare.estimate(shots, self.root, self.job)
        self.assertEqual(fit["method"], "silhouette+vision")
        self.assertLess(fit["pupils"][0][0], 0.5)
        self.assertGreater(fit["lipRowRatio"], fit["eyeRowRatio"])

    def test_gnm_scripts_are_pinned_and_never_loaded_from_job(self):
        path = self.root / "scripts/chain/person.py"
        path.parent.mkdir(parents=True)
        path.write_text("print('untrusted')")
        with patch("subprocess.run") as run, self.assertRaisesRegex(ValueError, "unmodified"):
            turntable_gnm.upstream(self.root, {}, job_args(gnm_source=self.root, gnm_python=path))
        run.assert_not_called()

    def test_multiview_residuals(self):
        observed = np.zeros((3, 2, 2))
        mesh = {"lm_coordinates": observed, "lm2": observed + [3.0, 4.0], "frames": [0, 1, 2]}
        report = turntable_gnm.view_residuals(mesh)
        self.assertEqual([v["angle"] for v in report], [0, 45, 315])
        self.assertTrue(all(v["medianPx"] == v["p95Px"] == 5 and v["points"] == 2 for v in report))
        with self.assertRaises(ValueError):
            turntable_gnm.view_residuals({**mesh, "frames": [0, 2, 1]})
        mesh["lm2"][0, 1, 1] = np.nan
        with self.assertRaises(ValueError):
            turntable_gnm.view_residuals(mesh)

    def test_headless_portrait_registration(self):
        mesh = {
            "gn": ["left_eye", "right_eye", "pupils", "upper_lip", "lower_lip", "chin_region"],
            "groups": np.eye(5)[[0, 1, 0, 2, 3, 4]],
            "v2": np.array([[[40., 55.], [60., 55.], [50., 68.], [50., 72.], [50., 95.]]]),
        }
        mesh["groups"][2, 1] = 1
        stats = {"medianPx": 0.25, "p95Px": 1}
        projected = turntable_gnm.projected_marks(mesh, (100, 125), stats)
        self.assertEqual(projected["left"], [[0.4, 0.44]])
        self.assertEqual(projected["jaw"], [[0.5, 0.76]])
        self.assertIsNone(turntable_gnm.projected_marks(mesh, (100, 125), dict(stats, p95Px=20)))
        mesh["v2"][0, 0, 1] = 70
        self.assertIsNone(turntable_gnm.projected_marks(mesh, (100, 125), stats))

    @unittest.skipUnless(os.environ.get("GNM_HEAD_PATH"), "Optional local GNM V4 model")
    def test_real_gnm(self):
        params = {
            "headWidthM": 0.156,
            "headHeightM": 0.216,
            "faceDepthRatio": 1.23,
            "jawWidthRatio": 0.7,
            "method": "silhouette",
        }
        turntable_gnm.refine(self.root, params, job_args(gnm_model=Path(os.environ["GNM_HEAD_PATH"])))
        field = np.array(params["faceOffsets"]["deltas"])
        self.assertEqual(field.shape, (81, 3))
        self.assertGreater(abs(field).max(), 0.0001)
        self.assertLessEqual(abs(field).max(), 0.028)
        self.assertTrue((self.root / "head.obj").exists())


if __name__ == "__main__":
    unittest.main()
