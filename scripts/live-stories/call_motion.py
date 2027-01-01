"""Native host implementation of the Pocket Avatar 1.5.1 quick motion window.

Pocket Avatar, Copyright 2026 Steve Darlow (https://darlow.me), Apache-2.0.
Adapted by Companion Intelligence for batched NumPy + ONNX Runtime. Retain
the distribution's LICENSE, NOTICE, THIRD_PARTY.md and on-screen credit.
The host owns all paths. No weights or executable model code come from callers.
"""
import base64
from hashlib import sha256
import json
from pathlib import Path

import numpy as np


FILES = {
    "mouth-8c9e3190.json": "8c9e3190dcf00d6bca133a39ed9510199d4e562a105c452635b6ca6bbd1cc9d6",
    "mouth.data": "2c4e6ddcdb0aa3c2a670b4168981b2dbf382af162d9b590192e68f8a00b45f66",
    "moves-5a6ef272.onnx": "5a6ef2726e3983113683c93842ba86e2dd7f9c6e7036b04a3de5b8aac4ad6865",
}
WINDOW = 110
SAMPLES = WINDOW * 640 + 400
POSE = 80 * 79
KEYPOINTS = 265


def checked(root, name):
    raw = (root / name).read_bytes()
    if sha256(raw).hexdigest() != FILES[name]:
        raise ValueError("Unexpected Pocket Avatar asset")
    return raw


def unpack(data, size):
    if not isinstance(data, str) or len(data) != 4 * ((size * 4 + 2) // 3):
        raise ValueError("Invalid motion request size")
    values = np.frombuffer(base64.b64decode(data, validate=True), dtype="<f4")
    if values.size != size or not np.isfinite(values).all():
        raise ValueError("Invalid motion input")
    return values


def pack(values):
    if not np.isfinite(values).all():
        raise ValueError("Invalid motion output")
    return base64.b64encode(values.astype("<f4", copy=False).tobytes()).decode("ascii")


def dither(size):
    # The SDK resets its seeded triangular-ish noise floor for every window.
    x = np.arange(1, 3 * size + 1, dtype=np.uint32) * 0x6D2B79F5 + 0x5BD1E995
    y = (x ^ (x >> 15)) * (x | 1)
    z = y ^ (y + ((y ^ (y >> 7)) * (y | 61)))
    noise = (z ^ (z >> 14)).astype(np.float64) / (2 ** 32)
    return (noise.reshape(size, 3).sum(axis=1) - 1.5) * 0.0002


def taps(x, distance, ahead):
    """Stack three dilated feature columns per frame, padding only the past."""
    last = x.shape[0] - (distance if ahead else 0)
    past = distance if ahead else 2 * distance
    padded = np.pad(x, ((past, 0), (0, 0)))
    return np.stack([padded[i:i + last] for i in (0, distance, 2 * distance)], axis=2)


def stabilize(face, active, meta):
    # Match the SDK's silence envelope, brow tracking and brief vowel holds.
    # All state belongs to one window, including when two sessions alternate.
    brow, lips = meta["brows"], meta["lips"]
    read, move = np.asarray(lips["read"]), np.asarray(lips["move"])
    brow_read, brow_move = np.asarray(brow["read"]), np.asarray(brow["move"])
    closed = np.asarray(meta["closed"])
    gate = peak = extra = weight = 0.0
    age, keep = 8, 1.0
    for i, row in enumerate(face):
        if active[max(0, i - 10):i + 5].any():
            gate *= 0.45
        else:
            gate += 0.2 * (1 - gate)
        if gate > .001:
            row += gate * (closed - row)
        expr = row[:100]
        level = expr @ brow_read
        if i == 0:
            slow = usual = level
        level += gate * (usual - level)
        weight += 1 - gate
        rate = 1 / max(weight, 1)
        slow += max(rate, 1 / 15) * (level - slow)
        usual += max(rate, .008) * (level - usual)
        expr += 3 * np.tanh(brow["gain"] * (slow - usual) / 3) * brow_move

        opening = row @ read + lips["zero"]
        age = 8 if opening >= 4 else age + 1
        peak = max(peak, opening)
        drop = max(min(peak, 2) - opening, 0)
        keep = min(keep, max(0, (opening + 1.2) / .4)) if drop else 1
        extra = keep * drop if age <= 7 and peak >= 1 else min(extra / 2, keep * drop)
        hold = extra * (1 - gate)
        if opening + hold < .5 and hold < .05:
            age, peak, extra = 0, opening, 0
        if hold >= .001:
            row += hold * move


def planner(directory):
    import onnxruntime as ort
    root = Path(directory)
    if not root.is_absolute():
        raise ValueError("Expected an absolute Pocket model directory")
    layout = json.loads(checked(root, "mouth-8c9e3190.json"))
    weights = checked(root, "mouth.data")
    meta = layout["meta"]
    ort.disable_telemetry_events()
    options = ort.SessionOptions()
    options.intra_op_num_threads = options.inter_op_num_threads = 1

    def network(data):
        return ort.InferenceSession(data, sess_options=options, providers=["CPUExecutionProvider"])

    graphs = {name: network(weights[start:start + size])
              for name, (start, size) in layout["parts"].items()}
    motion = network(checked(root, "moves-5a6ef272.onnx"))
    projection = np.column_stack((np.reshape(layout["lips"], (104, 5)), layout["ring"]))
    noise = dither(116 * 640)

    def predict(req):
        sound = unpack(req["sound"], SAMPLES)
        cond = unpack(req["cond"], POSE)
        kp = unpack(req["kp"], KEYPOINTS)
        # At 16 kHz, one 25 Hz frame spans 640 samples. Preserve the two
        # history frames and six frames of right context of the pinned model.
        wave = np.pad(sound, (0, noise.size - SAMPLES))
        power = np.mean(wave.reshape(-1, 640).astype(np.float64) ** 2, axis=1)
        wave += noise
        x = graphs["fe"].run(None, {"audio": np.pad(wave, (1280, 0))[None]})[0][2:118]
        for prefix, layers in (("t", meta["trunk"]), ("s", meta["slow"])):
            for i, layer in enumerate(layers):
                inputs = taps(x, layer["d"], layer["ahead"])
                x = graphs[prefix + str(i)].run(None, {"x": inputs})[0]
            if prefix == "t":
                trunk = x
        expr, jaw = graphs["out"].run(["expr", "jaw"], {"h": trunk, "s": x})
        face = np.column_stack((expr[:WINDOW], jaw[:WINDOW]))
        stabilize(face, power > 1e-5, meta)
        lips = face @ projection[:-1] + projection[-1]
        heard = np.zeros((1, WINDOW, 107), dtype=np.float32)
        heard[0, :, :100] = face[:, :100]
        heard[0, :, 103:106] = face[:, 100:]
        heard[0, :, 106] = np.log(np.sqrt(power[:WINDOW]) + 1e-4)
        moves = motion.run(None, {"heard": heard, "cond": cond.reshape(1, 80, 79),
                                  "kp": kp[None]})[0]
        return {"lips": pack(lips), "motion": pack(moves)}

    return predict
