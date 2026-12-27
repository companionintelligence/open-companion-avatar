"""Synthetic-only tests for the calibrated appearance fitter."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
try:
    import fit_photos as photo
except ModuleNotFoundError as exc:
    if exc.name not in ("numpy", "cv2"):
        raise
    photo = None


@unittest.skipUnless(
    photo, "Install NumPy and OpenCV to exercise the calibrated fitter"
)
class CaptureTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        cls.folder = Path(cls.tmp.name)
        photo.load_rig(cls.folder / "fit.so")
        photo.synthetic_fixture(cls.folder, 128)
        cls.manifest = cls.folder / "manifest.json"
        cls.template = cls.manifest.read_text()

    def setUp(self):
        self.manifest.write_text(self.template)
        self.doc = json.loads(self.template)

    def check_bad(self, why):
        self.manifest.write_text(json.dumps(self.doc))
        with self.assertRaisesRegex(ValueError, why):
            photo.inputs(self.folder, False, internal=True)

    def test_confirmations(self):
        with self.assertRaisesRegex(ValueError, "Explicit consent"):
            photo.inputs(self.folder, False)
        self.doc["source"] = "photo"
        self.manifest.write_text(json.dumps(self.doc))
        with self.assertRaisesRegex(ValueError, "consented photo"):
            photo.inputs(self.folder, True)

    def test_rig_and_pose(self):
        view = self.doc["views"][0]
        view["camera"][1] = float("nan")
        self.check_bad("Invalid camera")
        view["pitch"] = True
        self.check_bad("Invalid pose")
        self.doc["rig"] = "wrong"
        self.check_bad("Wrong rig")

    def test_disjoint_takes_and_content(self):
        views = self.doc["views"]
        views[1]["take"] = "holdout"
        views[1]["split"] = "holdout"
        views[1]["image"] = views[0]["image"]
        self.check_bad("Duplicate image")
        views[1]["take"] = "train"
        self.check_bad("overlaps splits")

    def test_private_paths_and_masks(self):
        view = self.doc["views"][0]
        view["image"] = "../view.png"
        self.check_bad("Invalid local")
        link = self.folder / "link.png"
        link.symlink_to("view_0.png")
        view["image"] = link.name
        self.check_bad("bounded local")
        view["image"] = "blank.png"
        image = photo.np.zeros((128, 128, 4), "u1")
        photo.cv2.imwrite(str(self.folder / view["image"]), image)
        self.check_bad("foreground mask")

    def test_original_camera_equivalence(self):
        view = photo.fit.pose(-15, 12, jaw=0.3)
        original = photo.fit.geometry(view, 128, photo.fit.dAxes)
        f = 1.35 * 128 / view["span"]
        view["camera"] = [f, f, 64, 64, 0, 0, 1.35, 0]
        calibrated = photo.camera_spec(view, 128)
        for a, b in zip(original, calibrated):
            photo.np.testing.assert_allclose(a, b, rtol=1e-6, atol=1e-6)

    def test_training_and_export_gate(self):
        frames = photo.inputs(self.folder, False, internal=True)
        with self.assertRaisesRegex(ValueError, "Holdout"):
            photo.train(frames)
        prior = photo.fit.baseline
        with self.assertRaisesRegex(ValueError, "Non-color"):
            photo.evaluate(frames, bytes([prior[0] ^ 1]) + prior[1:], self.folder, True)
        failed = photo.evaluate(frames, prior, self.folder, True)
        self.assertFalse(failed["accepted"])
        self.assertFalse((self.folder / "john.splat").exists())
        candidate = photo.train([v for v in frames if v[0] == "train"])
        result = photo.evaluate(frames, candidate, self.folder, True)
        self.assertTrue(result["accepted"])
        self.assertEqual(
            photo.fit.sha((self.folder / "john.face").read_bytes()), photo.RIG
        )
        self.assertEqual((self.folder / "john.splat").read_bytes(), candidate)
        self.assertEqual(photo.fit.sha(photo.fit.baseline), photo.MODEL)


if __name__ == "__main__":
    unittest.main()
