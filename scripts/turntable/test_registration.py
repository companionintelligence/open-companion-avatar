"""Local five-point registration and off-axis portrait regression checks."""
import hashlib
import json
import math
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import numpy as np
from PIL import Image, ImageDraw

import build
import prepare
from test_prepare import job_args, fixture


def points(degrees=0):
    theta = math.radians(degrees)
    a, b = math.cos(theta), math.sin(theta)
    raw = np.array([[-65, -20], [65, -20], [-40, 72], [40, 72], [0, 180]])
    return ((raw @ np.array([[a, b], [-b, a]]) + [256, 220]) / 512).tolist()


class Registration(unittest.TestCase):
    def setUp(self):
        parent = tempfile.TemporaryDirectory()
        self.addCleanup(parent.cleanup)
        self.root = Path(parent.name)
        self.face = Image.new("RGB", (512, 512), "white")
        ImageDraw.Draw(self.face).ellipse((76, 40, 436, 400), fill="black")
        body = Image.new("RGB", self.face.size, "white")
        ImageDraw.Draw(body).rectangle((201, 20, 311, 485), fill="black")
        self.images = {(k, a): image for k, image in (("face", self.face), ("body", body)) for a in prepare.ANGLES}

    def test_roll_keeps_lips_registered_to_the_leveled_crop(self):
        def measure(degrees):
            left, right, lip1, lip2, chin = points(degrees)
            return prepare.estimate(self.images, self.root, {"heightMeters": 1.72}, {
                "left": [left], "right": [right], "jaw": [chin], "lips": [lip1, lip2]
            })

        upright = measure(0)
        for angle in (-15, -10, 5, 10, 15):
            angled = measure(angle)
            for key in ("lipWidthRatio", "lipRowRatio", "eyeDistanceRatio", "eyeRowRatio"):
                self.assertAlmostEqual(upright[key], angled[key], delta=0.001)

    def test_exact_frame_import_and_stale_rejection(self):
        fixture(self.root, "face", "mp4")
        fixture(self.root, "body", "mp4")
        self.face.crop((64, 0, 448, 512)).resize((1080, 1440)).save(self.root / "front.jpg")
        frame = (self.root / "front.jpg").read_bytes()
        reg = {"points": [[(x - 0.5) * 4 / 3 + 0.5, y] for x, y in points()],
               "width": 1080, "height": 1440,
               "sha256": hashlib.sha256(frame).hexdigest(), "seconds": 0.125}
        job = {"format": "companion.turntable", "version": 1, "consent": True, "heightMeters": 1.72,
               "face": "face.mp4", "body": "body.mp4", "registration": reg}
        with ZipFile(self.root / "job.zip", "w") as z:
            for name in ["face.mp4", "body.mp4", "front.jpg"]:
                z.write(self.root / name, name)
            z.writestr("job.json", json.dumps(job))
        dest = self.root / "out"
        build.extract(self.root / "job.zip", dest)
        with patch("prepare.landmarks", side_effect=AssertionError("unwanted automatic registration")):
            out = prepare.prepare(dest, job_args())
        fit = json.loads((out / "fit.json").read_text())
        self.assertEqual(fit["method"], "silhouette+manual")
        self.assertEqual((out / "face-0.jpg").read_bytes(), frame)
        self.assertIn("lipWidthRatio", fit)
        for edits in [
            {"sha256": "0" * 64}, {"width": 640}, {"seconds": -1}, {"seconds": True},
            {"points": points()[::-1]}, {"points": [*points()[:4], [0.5, 0.3]]},
            {"points": [[1.2, 0.3], *points()[1:]]}, {"points": points()[:4]},
            {"points": [*points()[:2], points()[3], points()[2], points()[4]]},
            {"points": points(42)}, {"points": [[float("nan"), 0.4], *points()[1:]]},
        ]:
            (dest / "job.json").write_text(json.dumps(dict(job, registration={**reg, **edits})))
            with self.assertRaises(ValueError):
                prepare.load_job(dest)
        out.rename(dest / "saved-fit")
        self.face.save(dest / "front.jpg")
        reg.update(width=512, height=512, points=points(),
                   sha256=hashlib.sha256((dest / "front.jpg").read_bytes()).hexdigest())
        (dest / "job.json").write_text(json.dumps(job))
        with self.assertRaisesRegex(ValueError, "match the face clip"):
            prepare.prepare(dest, job_args())
        (dest / "front.jpg").unlink()
        with self.assertRaises(ValueError):
            (dest / "job.json").write_text(json.dumps(job))
            prepare.load_job(dest)
