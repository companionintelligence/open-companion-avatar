"""Render the five dialogue banks or synthesize a live reply.

Run with uv run --with ptts==0.10.2 scripts/island_voices.py. The first
run fetches the model and named voice presets into the user's HF cache.
Only the rendered speech belongs in the web build.
"""
import io
import json
import os
import subprocess
import wave
import zlib
from pathlib import Path

import numpy as np
import ptts

ROOT = Path(__file__).resolve().parents[1]
SCENES = ROOT / "packages/core/src/components/scene/environment/dioramas"
BOOK = json.loads((SCENES / "dialogue.json").read_text(encoding="utf-8"))
RATE = 24000
# Alternate takes selected after a transcription pass over the dialogue.
TAKES = {
    "Right. I’ll watch the water, you watch the sail.": 60240,
    "The lanterns went out. Gran’s still coming!": 50139,
    "There’s a basket of pears here for you.": 50139,
    "Another turn before supper?": 70000,
    "I’ll pencil in a short delay.": 50139
}


class Voices:
    def __init__(self):
        ptts.set_num_threads(min(5, os.cpu_count() or 1))
        model = os.environ.get("ISLAND_VOICE_MODEL", "hf://gradium/phonon-31m-en")
        self.model = ptts.TTS(model, lang="en", quant="q8")
        if self.model.sample_rate != RATE:
            raise ValueError("Expected a 24 kHz Phonon voice")
        # Resolve presets during setup, so no first-use fetch delays an exchange.
        for story in BOOK.values():
            for actor in story["cast"]:
                with self.model.stream("Hi.", voice=actor["voice"]) as stream:
                    next(stream)

    def render(self, actor, line, limit=7):
        words = line.replace("’", "'").replace("…", "...")
        seed = TAKES.get(line, zlib.crc32(words.encode()))
        # A little more pitch variation on calls and questions than on replies.
        temperature = .49 if words.endswith(("!", "?")) else .38
        audio = self.model.synth(words, voice=actor["voice"], seed=seed, temperature=temperature)
        if not np.isfinite(audio).all():
            raise ValueError("Invalid audio")
        active = np.flatnonzero(abs(audio) > .009)
        if not len(active):
            raise ValueError("Silent take")
        audio = audio[max(0, active[0] - 1056):active[-1] + 3000]
        tempo = len(audio) / RATE / limit
        if tempo > 1.12:
            print(f"Check pace ({tempo:.2f}x) {line}", flush=True)
        if tempo > 1:
            # Preserve pitch and the quiet attacks at either end of the take.
            pcm = subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "f32le", "-ar", str(RATE),
                                  "-i", "-", "-af", f"atempo={tempo + .012}",
                                  "-f", "f32le", "-"], input=audio.tobytes(), stdout=subprocess.PIPE, check=True)
            audio = np.frombuffer(pcm.stdout, dtype="float32")
        # Remove DC/rumble, then use a soft knee to control loud syllables.
        # Window the edges even after time stretching to avoid a click on cuts.
        audio = np.frombuffer(subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-f", "f32le", "-ar", str(RATE), "-i", "-",
             "-af", "highpass=f=68,acompressor=threshold=0.17:ratio=2:attack=12:release=110",
             "-f", "f32le", "-"], input=audio.tobytes(), stdout=subprocess.PIPE, check=True
        ).stdout, dtype="float32").copy()
        fade = min(240, len(audio) // 2)
        audio[:fade] *= np.linspace(0, 1, fade)
        audio[-fade:] *= np.linspace(1, 0, fade)
        # Measure on speech so a deliberate pause doesn't make a phrase louder.
        rms = np.sqrt(np.mean(np.square(audio[np.abs(audio) > .008])))
        level = min(.9 / max(abs(audio).max(), .01), .13 / max(rms, .01))
        return (audio * level * 32767).astype("<i2").tobytes()


def wav(pcm):
    out = io.BytesIO()
    with wave.open(out, "wb") as writer:
        writer.setparams((1, 2, RATE, 0, "NONE", ""))
        writer.writeframes(pcm)
    return out.getvalue()


def export():
    voices = Voices()
    folder = ROOT / "assets/environments/islands"
    folder.mkdir(exist_ok=True)
    manifest = {}
    for key, story in BOOK.items():
        tape = bytearray()
        markers = {}

        def add(name, who, words, limit=7):
            tape.extend(bytes(2400))
            clip = voices.render(story["cast"][who], words, limit)
            markers[name] = [round(len(tape) / RATE / 2, 4), round(len(clip) / RATE / 2, 4)]
            tape.extend(clip)
            tape.extend(bytes(4800))

        script = story["script"]
        for n, (at, speaker, words) in enumerate(script):
            until = script[n + 1][0] if n + 1 < len(script) else 22
            add(str(n), speaker, words, until - at - (.12 if words.endswith('!') else .21))
        for intent, pair in story["replies"].items():
            for speaker, words in enumerate(pair):
                add(intent + str(speaker), speaker, words)
        for cue, (speaker, words) in story["field"].items():
            add("field-" + cue, speaker, words)
        manifest[key] = markers
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", "-", "-b:a", "128k",
                        str(folder / f"{key}.mp3")], input=wav(tape), check=True)
        print(key, len(markers), "lines", len(tape) / RATE / 2, "seconds", flush=True)
    (SCENES / "voiceCues.json").write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    export()
