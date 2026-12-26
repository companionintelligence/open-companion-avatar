"""Check the rendered speech against the script. Prints likely misreads for review.

Run with uv run --python 3.12 --with faster-whisper scripts/check_island_voices.py
or add one or more world keys to limit the pass. Recognition is approximate,
especially for invented names and accents. No audio leaves the machine.
"""
import argparse
import json
import re
import subprocess
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

ROOT = Path(__file__).resolve().parents[1]
SCENES = ROOT / "packages/core/src/components/scene/environment/dioramas"
RATE = 16000


def clean(text):
    return re.sub("[^a-z0-9 ]", "", text.lower().replace("-", " ")).strip()


def review(engine, key, scene, cues):
    bank = ROOT / "assets/environments/islands" / (key + ".mp3")
    raw = subprocess.check_output(["ffmpeg", "-loglevel", "error", "-i", str(bank),
                                   "-ar", str(RATE), "-ac", "1", "-f", "f32le", "-"])
    samples = np.frombuffer(raw, np.float32)
    for cue, (start, length) in cues.items():
        if cue.isdigit():
            words = scene["script"][int(cue)][-1]
        elif cue.startswith("field-"):
            words = scene["field"][cue[6:]][1]
        else:
            words = scene["replies"][cue[:-1]][int(cue[-1])]
        clip = samples[round(RATE * start):round(RATE * (start + length))]
        if len(clip) < RATE * .25 or not np.isfinite(clip).all() or np.max(abs(clip)) < .01:
            raise ValueError(f"Missing speech in {key} at {start}s")
        segments, _ = engine.transcribe(np.pad(clip, (2400, 3600)), language="en",
                                        beam_size=2, condition_on_previous_text=False, temperature=0)
        heard = " ".join(s.text.strip() for s in segments)
        if SequenceMatcher(None, clean(words), clean(heard)).ratio() < .96:
            print(f"{key} · {cue} · {start:.2f}s   {words}   →   {heard}", flush=True)
    print(f"{key} · checked {len(cues)} clips", flush=True)


if __name__ == "__main__":
    book = json.loads((SCENES / "dialogue.json").read_text(encoding="utf-8"))
    markers = json.loads((SCENES / "voiceCues.json").read_text())
    args = argparse.ArgumentParser()
    args.add_argument("worlds", nargs="*")
    worlds = args.parse_args().worlds or list(book)
    if set(worlds) - book.keys():
        args.error("Choose from " + ", ".join(book))
    model = WhisperModel("base.en", device="cpu", compute_type="int8", cpu_threads=6)
    for world in worlds:
        review(model, world, book[world], markers[world])
