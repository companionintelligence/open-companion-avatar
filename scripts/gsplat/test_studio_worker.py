"""Deterministic calibration targets only. No identities, recordings or networking."""
import hashlib
import io
import json
from pathlib import Path
import os
import struct
import tempfile
import unittest

from test_convert import fixture
from convert import DETAIL, convert

try:
    import numpy as np
    from PIL import Image
    from studio_head import POINT, EYE_Y
    from studio_worker import validate, load, build, enqueue, process_one
except ModuleNotFoundError as e:
    if e.name not in ("numpy", "PIL"):
        raise
    raise unittest.SkipTest("Install the offline Studio worker dependencies")


def crop(kind="PNG"):
    # A chart with a known illumination ramp. The target has no facial features.
    y, x = np.mgrid[0:256, 0:256]
    rgb = np.stack([142 + x / 3, 95 + x / 4, 60 + x / 5], axis=2)
    out = io.BytesIO()
    Image.fromarray(rgb.astype(np.uint8)).save(out, format=kind)
    return out.getvalue()


def cloud(n=320, rgb=False):
    # A synthetic hemisphere sampled densely enough to exercise reduction.
    y, x = np.mgrid[-1:1:complex(0, n), -1:1:complex(0, n)]
    keep = x*x + y*y < 1
    x, y = x[keep], y[keep]
    z = np.sqrt(1 - x*x - y*y)
    fields = ["x", "y", "z"]
    colors = []
    if rgb:
        colors = ["red", "green", "blue"]
    else:
        fields.extend("f_dc_0 f_dc_1 f_dc_2 opacity scale_0 scale_1 scale_2 rot_0 rot_1 rot_2 rot_3".split())
    header = f"ply\nformat binary_little_endian 1.0\nelement vertex {len(x)}\n"
    header += "".join(f"property float {k}\n" for k in fields)
    header += "".join(f"property uchar {k}\n" for k in colors) + "end_header\n"
    data = np.zeros(len(x), dtype=[(k, "<f4") for k in fields] + [(k, "u1") for k in colors])
    data["x"], data["y"], data["z"] = 0.8*x, y, z
    if rgb:
        data["red"], data["green"], data["blue"] = 170, 120, 100
    else:
        data["rot_0"], data["opacity"] = 1, 4
        for axis in "012":
            data["scale_" + axis] = -5
    return header.encode() + data.tobytes()


def lam():
    def shapes(m):
        mesh = m["meshes"][0]
        for channel in DETAIL:
            for name in channel:
                mesh["extras"]["targetNames"].append(name)
                mesh["primitives"][0]["targets"].append({"POSITION": 1})
    return fixture(change=shapes)


def request(source="photo", **extras):
    return json.dumps(dict({"version": 1, "consent": True, "source": source,
                            "name": "sample", "lighting": 1.0}, **extras)).encode()


def approved(folder, name, blob, source="photo", **extras):
    folder.mkdir()
    (folder / name).write_bytes(blob)
    (folder / "job.json").write_bytes(request(source, **extras))
    return folder


class StudioTest(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.tmp = Path(scratch.name)
        self.queue = self.tmp / "spool"

    def test_photo_and_calibration(self):
        src = approved(self.tmp / "in", "portrait.png", crop(), neck="#905848")
        out = self.tmp / "result"
        result = build(src, out, "cpu")
        self.assertGreater(result["points"], 20000)
        self.assertLessEqual(result["points"], 50000)
        measures = result["adjustments"]
        self.assertTrue(measures["lightingApplied"])
        self.assertTrue(measures["neckApplied"])
        self.assertLess(measures["cheekLumaGapAfter"], measures["cheekLumaGapBefore"] * 0.3)
        self.assertEqual(len(result["rowsPerExpression"]), 12)
        self.assertGreater(min(result["rowsPerExpression"]), 0)
        points = np.fromfile(out / "sample.splat", POINT)
        self.assertEqual(len(points), result["points"])
        self.assertTrue(np.any(np.abs(points["p"][:, 1] - EYE_Y) < 0.001))
        self.assertEqual((out / "sample.face").read_bytes()[:8], struct.pack("<4sI", b"CF2\xff", len(points)))
        (src / "job.json").write_bytes(request(lighting=0))
        alt = self.tmp / "alt"
        second = build(src, alt, "cpu")
        self.assertEqual(result["faceSha256"], second["faceSha256"])
        self.assertNotEqual(result["splatSha256"], second["splatSha256"])
        self.assertEqual(result["inputSha256"], second["inputSha256"])
        self.assertNotEqual(result["jobSha256"], second["jobSha256"])
        original = np.fromfile(alt / "sample.splat", POINT)
        self.assertTrue(np.array_equal(original["p"], points["p"]))
        lower = points["p"][:, 1] < 1.54
        color = np.median(points["color"][lower, :3], axis=0)
        self.assertLess(np.linalg.norm(color - [144, 88, 72]), 6)
        with self.assertRaises(ValueError):
            build(src, out, "cpu")
        self.assertEqual(hashlib.sha256((out / "sample.splat").read_bytes()).hexdigest(), result["splatSha256"])

    def test_scan_and_rgb_cloud(self):
        for i, data in enumerate([cloud(), cloud(140, rgb=True)]):
            src = approved(self.tmp / f"in{i}", "scan.ply", data, "scan")
            out = self.tmp / f"out{i}"
            result = build(src, out, "cpu")
            self.assertLessEqual(result["points"], 50000)
            self.assertGreater(result["points"], 10000)
            self.assertTrue(all(result["rowsPerExpression"]))
            rows = np.fromfile(out / "sample.splat", POINT)
            self.assertGreater(rows["p"][:, 1].max(), 1.77)
            self.assertLess(rows["p"][:, 1].min(), 1.56)
            self.assertTrue(np.isfinite(rows["s"]).all())

    def test_lam_stays_registered(self):
        original = lam()
        src = approved(self.tmp / "in", "head.zip", original, "lam", lighting=0)
        out = self.tmp / "out"
        result = build(src, out, "cpu")
        self.assertEqual(result["points"], 2)
        self.assertEqual(convert(original), ((out / "sample.splat").read_bytes(), (out / "sample.face").read_bytes()))

    def test_reject_untrusted_settings(self):
        for kwargs in ({"version": True}, {"consent": 1}, {"consent": False}, {"name": "../someone"},
                       {"name": "a" * 49}, {"lighting": float("nan")}, {"lighting": -1},
                       {"lighting": 1.1}, {"neck": "bad"}, {"source": "url"},
                       {"command": "injected"}, {"endpoint": "https://example.org"}):
            with self.assertRaises(ValueError):
                validate(request(**kwargs))
        with self.assertRaises(ValueError):
            validate(b'{"version":1,"name":"a","consent":false,"consent":true,"source":"photo"}')

    def test_invalid_and_truncated_files_never_publish(self):
        folder = self.tmp / "result"
        for i, (name, data, kind) in enumerate((
            ("portrait.png", b"", "photo"), ("portrait.png", b"PNG", "photo"),
            ("head.zip", b"bad", "lam"), ("scan.ply", cloud(100)[:-4], "scan"),
            ("scan.ply", cloud(64).replace(b"element vertex", b"element face"), "scan"),
        )):
            src = approved(self.tmp / f"s{i}", name, data, kind)
            with self.assertRaises(Exception):
                build(src, folder, "cpu")
            self.assertFalse(folder.exists())

    def test_private_queue(self):
        src = approved(self.tmp / "in", "portrait.jpg", crop("JPEG"))
        token = enqueue(src, self.queue)
        self.assertEqual(len(token), 32)
        payload = self.queue / "pending" / token / "portrait.jpg"
        self.assertEqual(payload.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.queue.stat().st_mode & 0o777, 0o700)
        # Snapshot protects the queued input from accidental replacement.
        (src / "portrait.jpg").write_bytes(b"broken")
        self.assertEqual(process_one(self.queue, "cpu"), (token, "done"))
        self.assertFalse(payload.exists())
        result = self.queue / "done" / token
        self.assertEqual({p.name for p in result.iterdir()}, {"sample.splat", "sample.face", "report.json"})
        for p in result.iterdir():
            self.assertEqual(p.stat().st_mode & 0o777, 0o600)
        self.assertFalse(any((self.queue / "running").iterdir()))
        invalid = enqueue(src, self.queue)
        self.assertEqual(process_one(self.queue, "cpu"), (invalid, "failed"))
        self.assertEqual([p.name for p in (self.queue / "failed" / invalid).iterdir()], ["report.json"])
        self.assertFalse(any((self.queue / "running").iterdir()))
        self.assertIsNone(process_one(self.queue, "cpu"))
        self.assertEqual((src / "portrait.jpg").read_bytes(), b"broken")

    def test_refuse_links_and_shared_spool(self):
        source = approved(self.tmp / "input", "portrait.png", crop())
        self.queue.mkdir()
        self.queue.chmod(0o755)
        with self.assertRaises(ValueError):
            enqueue(source, self.queue)
        os.link(source / "portrait.png", self.tmp / "elsewhere")
        with self.assertRaises(ValueError):
            load(source)
        (source / "portrait.png").unlink()
        (source / "portrait.png").symlink_to(self.tmp / "elsewhere")
        with self.assertRaises(OSError):
            load(source)
        (self.tmp / "alias").symlink_to(source, target_is_directory=True)
        with self.assertRaises(OSError):
            load(self.tmp / "alias")

    @unittest.skipUnless(os.environ.get("CI_STUDIO_VERIFY_CUDA") == "1", "GPU route opt-in")
    def test_cuda_approximately_matches_cpu(self):
        src = approved(self.tmp / "in", "portrait.png", crop())
        cpu = build(src, self.tmp / "cpu", "cpu")
        cuda = build(src, self.tmp / "cuda", "cuda")
        self.assertEqual(cpu["splatSha256"], cuda["splatSha256"])
        self.assertEqual(cpu["rowsPerExpression"], cuda["rowsPerExpression"])
        def dense(path):
            data = path.read_bytes()
            values = np.zeros((12, cpu["points"], 3), dtype=np.float32)
            offset = 8
            for channel in range(12):
                n, = struct.unpack_from("<I", data, offset)
                offset += 4
                for index, *delta in struct.iter_unpack("<H3f", data[offset:offset+n*14]):
                    values[channel, index] = delta
                offset += n*14
            return values
        np.testing.assert_allclose(dense(self.tmp / "cpu/sample.face"), dense(self.tmp / "cuda/sample.face"), atol=1e-6)
