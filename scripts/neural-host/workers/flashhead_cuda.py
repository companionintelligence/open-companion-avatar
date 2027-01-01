"""SoulX-FlashHead Lite on an NVIDIA card, 512 x 512 at 25 pictures a second."""
import argparse
import os
import sys
from pathlib import Path

from speech import FPS, Wire

cli = argparse.ArgumentParser(description=__doc__)
cli.add_argument("--code", type=Path, required=True, help="SoulX-FlashHead checkout")
cli.add_argument("--models", type=Path, required=True, help="holds SoulX-FlashHead-1_3B and wav2vec2-base-960h")
cli.add_argument("--portrait", type=Path, required=True, help="a face you have permission to animate")
cli.add_argument("--frames", type=int, choices=(25, 33), default=33, help="25 starts sooner and has less time to spare")
args = cli.parse_args()
code, models, portrait = (path.resolve(strict=True) for path in (args.code, args.models, args.portrait))

wire = Wire()
os.environ["HF_HUB_OFFLINE"] = "1"
# FlashHead reads its settings from the folder it is started in.
os.chdir(code)
sys.path.insert(0, str(code))

import cv2
import numpy as np
import torch
import flash_head.inference as model
import flash_head.src.pipeline.flash_head_pipeline as runtime

# Compiling takes minutes at every start and wins little at this size.
runtime.COMPILE_VAE = runtime.COMPILE_MODEL = False
torch.set_num_threads(4)
torch.backends.cuda.matmul.allow_tf32 = torch.backends.cudnn.allow_tf32 = True
cv2.setNumThreads(1)
SEED = 71


def jpeg(rgb):
    return cv2.imencode(".jpg", cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 90])[1].tobytes()


with torch.inference_mode():
    pipe = model.get_pipeline(1, str(models / "SoulX-FlashHead-1_3B"), "lite", str(models / "wav2vec2-base-960h"))
    model.infer_params.update(frame_num=args.frames, sample_steps=4)
    settings = model.get_infer_params()
    # Each block repeats the last few pictures of the one before it.
    repeated = settings["motion_frames_num"]
    step = args.frames - repeated
    window = settings["cached_audio_duration"] * FPS
    model.get_base_data(pipe, str(portrait), SEED, False)

    def draw(history):
        heard = model.get_audio_embedding(pipe, history, window - args.frames, window)
        return model.run_pipeline(pipe, heard)[repeated:].to(torch.uint8).cpu().numpy()

    # The first block and the ones after it take different paths, so warm up both.
    still = draw(np.zeros(window * 640, np.float32))[0]
    draw(np.zeros(window * 640, np.float32))
    wire.ready(still.shape[0], jpeg(still))

    for turn in wire.turns():
        history = np.zeros(window * 640, np.float32)
        pipe.reset_person_name()
        pipe.generator.manual_seed(SEED)
        for first in range(0, turn.frames, step):
            if turn.stopped:
                break
            block = turn.samples[first * 640:(first + step) * 640]
            history = np.concatenate((history[step * 640:], np.pad(block, (0, step * 640 - len(block)))))
            for offset, picture in enumerate(draw(history)[:turn.frames - first]):
                wire.frame(turn, first + offset, jpeg(picture))
