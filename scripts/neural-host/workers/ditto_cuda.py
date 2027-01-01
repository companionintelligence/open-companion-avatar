"""Ditto on an NVIDIA card with its PyTorch models. Noncommercial: see its InsightFace detector."""
import argparse
import os
import pickle
import sys
from pathlib import Path

from speech import Wire

cli = argparse.ArgumentParser(description=__doc__)
cli.add_argument("--code", type=Path, required=True, help="ditto-talkinghead checkout with ditto.patch applied")
cli.add_argument("--models", type=Path, required=True, help="holds ditto_cfg and ditto_pytorch")
cli.add_argument("--portrait", type=Path, required=True, help="a face you have permission to animate")
args = cli.parse_args()
code, models, portrait = (path.resolve(strict=True) for path in (args.code, args.models, args.portrait))

wire = Wire()
os.environ["HF_HUB_OFFLINE"] = "1"
os.chdir(code)
sys.path.insert(0, str(code))

# Ditto compiles a small Cython module with distutils, which Python 3.12 only has through setuptools.
import setuptools  # noqa: F401
import cv2
import numpy as np
import torch
import stream_pipeline_online as ditto

torch.set_num_threads(4)
# Pictures of context before, during and after each step of the speech encoder.
SPLIT = (3, 5, 2)
CHUNK = sum(SPLIT) * 640 + 80
sink = current = None


class Pictures:
    """Ditto writes a video file. Take its pictures instead."""

    def __init__(self, *_args, **_options):
        pass

    def __call__(self, picture, fmt="bgr"):
        sink(picture if fmt == "bgr" else cv2.cvtColor(picture, cv2.COLOR_RGB2BGR))

    def close(self):
        pass


ditto.VideoWriterByImageIO = Pictures


def jpeg(bgr):
    return cv2.imencode(".jpg", bgr, [cv2.IMWRITE_JPEG_QUALITY, 90])[1].tobytes()


with (models / "ditto_cfg/v0.4_hubert_cfg_trt_online.pkl").open("rb") as file:
    options = pickle.load(file)["default_kwargs"]
sdk = ditto.StreamSDK(str(models / "ditto_cfg/v0.4_hubert_cfg_pytorch.pkl"), str(models / "ditto_pytorch"))


def skippable(step):
    """Ditto queues up to a whole line of pictures. Its stop flag can leave a thread waiting on a full
    queue for good, so a stopped line runs through the queue with the last result instead of new work."""
    last = None

    def run(*inputs):
        nonlocal last
        if last is None or not (current and current.stopped):
            last = step(*inputs)
        return last

    return run


sdk.warp_f3d, sdk.decode_f3d, sdk.putback = map(skippable, (sdk.warp_f3d, sdk.decode_f3d, sdk.putback))


def speak(samples, frames, take, turn=None):
    global sink, current
    count = 0
    current = turn

    def sink(picture):
        nonlocal count
        # It pads the end of a line with a few pictures too many.
        if count < frames:
            take(count, picture)
        count += 1

    sdk.setup(str(portrait), "unused.mp4", **options)
    sdk.setup_Nd(N_d=frames)
    padded = np.pad(samples, (SPLIT[0] * 640, CHUNK))
    for start in range(0, len(samples) + SPLIT[0] * 640, SPLIT[1] * 640):
        if turn and turn.stopped:
            break
        sdk.run_chunk(padded[start:start + CHUNK], SPLIT)
    sdk.close()


warm = []
speak(np.zeros(16000, np.float32), 25, lambda _index, picture: warm.append(picture))
wire.ready(warm[0].shape[0], jpeg(warm[0]))
for turn in wire.turns():
    speak(turn.samples, turn.frames, lambda index, picture: wire.frame(turn, index, jpeg(picture)), turn)
