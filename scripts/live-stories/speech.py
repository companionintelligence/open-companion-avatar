"""Local, single-user speech worker. Newline-delimited JSON on private pipes only."""
import base64
import json
import os
import sys
import time

import numpy as np

out = sys.stdout
sys.stdout = sys.stderr
os.environ.update(HF_HUB_OFFLINE="1", TOKENIZERS_PARALLELISM="false")


def recognizer():
    from faster_whisper import WhisperModel
    device = os.getenv("AVATAR_ASR_DEVICE", "cpu")
    engine = WhisperModel("base.en", device=device, compute_type="float16" if device == "mps" else "int8",
                          cpu_threads=5, local_files_only=True)

    def recognize(req):
        audio = np.frombuffer(base64.b64decode(req["pcm"], validate=True), dtype="<i2").astype(np.float32) / 32768
        if not 4000 <= len(audio) <= 16_000 * 20 or np.max(np.abs(audio)) < 0.005:
            raise ValueError("Expected speech")
        segments, _ = engine.transcribe(audio, language="en", beam_size=1, best_of=1, temperature=0,
                                        condition_on_previous_text=False, without_timestamps=True,
                                        hotwords=req.get("vocabulary"),
                                        chunk_length=min(24, len(audio)//16000+2))
        text = " ".join(s.text.strip() for s in segments if s.no_speech_prob < 0.85).strip()
        if not text:
            raise ValueError("No speech")
        return {"text": text}

    # Wake the decoder after idle time. Discard all output from the synthetic tone.
    tone = base64.b64encode((500*np.sin(np.arange(24000)*0.13)).astype("<i2"))
    last_active = None

    def run(req):
        nonlocal last_active
        if req == {"prepare": True}:
            if last_active is None or time.monotonic()-last_active >= 12:
                try:
                    recognize({"pcm": tone})
                except ValueError:
                    pass  # No text from a tone is expected.
                last_active = time.monotonic()
            return {"ready": True}
        result = recognize(req)
        last_active = time.monotonic()
        return result

    run({"prepare": True})
    return run


def room_onnx(engine, voice_path):
    """Adapter for the Companion timestamped Kokoro ONNX service module."""
    import io
    import wave
    from concurrent.futures import ThreadPoolExecutor

    # Load the model and its English dictionary independently. Await both before synthesis.
    with ThreadPoolExecutor(max_workers=1) as pool:
        model = pool.submit(engine._load)
        engine._phonemizer(False)
        model.result()
    style = np.fromfile(voice_path, dtype="<f4").reshape(-1, 1, 256)
    if not style.size or not np.isfinite(style).all():
        raise ValueError("Invalid voice pack")
    engine._voices["af_heart"] = style

    def synthesize(req):
        text = req["text"].strip()
        if not 0 < len(text) <= 320 or req["voice"] != "af_heart":
            raise ValueError("Invalid room phrase")
        buf, _ = engine._synthesize(engine.SpeakRequest(voice="af_heart", text=text, speed=1.09))
        with wave.open(io.BytesIO(buf)) as reader:
            if (reader.getframerate(), reader.getsampwidth(), reader.getnchannels()) != (24000, 2, 1):
                raise ValueError("Unexpected audio format")
            audio = np.frombuffer(reader.readframes(reader.getnframes()), dtype="<i2").astype(np.float32)/32768
        active = np.flatnonzero(np.abs(audio) > .003)
        if not len(active):
            raise ValueError("Silent response")
        clip = audio[max(0, active[0]-480):active[-1]+1700]
        gain = min(2, .125/max(.02, np.sqrt(np.mean(clip**2))))
        pcm = (np.tanh(clip*gain)*32767).astype("<i2")
        return {"pcm": base64.b64encode(pcm).decode(), "rate": 24000}

    synthesize({"text": "Ready.", "voice": "af_heart"})
    return synthesize


def _call_activity(audio, active, units, lengths):
    # A few low-level clicks in the model's initial silence or final
    # punctuation can add hundreds of milliseconds to a short phrase. Use
    # the predicted padding as a hard limit, never gate the speech itself.
    def sparse(indices):
        audible = np.abs(audio[indices]) >= .01
        # Keep even quiet onsets and releases with 1.5 ms of activity
        # in a rolling 10 ms window. Count crossings in either direction.
        audible[:-35] |= np.abs(indices[35:] - indices[:-35]) < 240
        return int(audible.argmax()) if audible.any() else len(indices)

    lead = lengths[0] * 600
    trailing = lengths[-1] + (lengths[-2] if units and units[-1] in ",.;:!?" else 0)
    begin = sparse(active[:active.searchsorted(lead)])
    stop = len(active) - sparse(active[active.searchsorted(len(audio) - trailing * 600):][::-1])
    if begin >= stop:
        return active
    # A difference shorter than a picture is not worth changing, especially
    # near faint fricatives. Retain the normal pre-roll and breath below.
    if active[begin] - active[0] < 960:
        begin = 0
    if active[-1] - active[stop - 1] < 960:
        stop = len(active)
    return active[begin:stop]


def _call_start(audio, first, units):
    # Prefer 8 ms of lead when at least 40 ms of model padding precedes
    # a clear attack. Keep the normal 20 ms if the discarded part contains
    # a quiet consonant, an isolated peak, or a weak initial release.
    start = max(0, first - 480)
    # Give an initial hiss the full attack window even when it crosses
    # the level threshold abruptly. Stress and quotes can precede it.
    initial = next((p for p in units if p.isalpha() and p not in "ˌˈ"), None)
    if initial in ("s", "ʃ", "ʧ"):
        return start
    if first < 960 or np.max(np.abs(audio[first:first+120])) < .01:
        return start
    cut = first - 192
    edge = audio[start:cut]
    if np.max(np.abs(edge)) > .0015 or np.mean(edge**2) > .0005**2:
        return start
    # Within one millisecond of the new edge, prefer a near-zero sample
    # so that the join from silence is free of a step.
    quiet = np.flatnonzero(np.abs(audio[cut-24:cut+1]) < .0005)
    return cut - 24 + int(quiet[-1]) if quiet.size else start


def _opening_sample(pcm):
    # Three consecutive 5 ms windows with sustained activity reject a
    # one-off tick. Look only in the opening 120 ms of the delivered PCM.
    blocks = min(24, len(pcm) // 120)
    if blocks < 3:
        return None
    loud = np.abs(pcm[:120*blocks].reshape(blocks, 120)) > 160
    voiced = np.count_nonzero(loud, axis=1) >= 20
    runs = np.flatnonzero(voiced[:-2] & voiced[1:-1] & voiced[2:])
    if runs.size:
        first = int(runs[0])
        return first * 120 + int(loud[first].argmax())


def timed_clip(audio, units, lengths, tail=1700, *, call=False):
    if len(lengths) != len(units)+2 or sum(lengths)*600 != len(audio) or not np.isfinite(audio).all():
        raise ValueError("Misaligned speech")
    active = np.flatnonzero(np.abs(audio) > 0.003)
    if not len(active):
        raise ValueError("Silent response")
    if call:
        active = _call_activity(audio, active, units, lengths)
    first = int(active[0])
    start = _call_start(audio, first, units) if call else max(0, first - 480)
    end = min(len(audio), int(active[-1])+tail)
    cursor = lengths[0]*600-start
    ipa = []
    for phoneme, frames in zip(units, lengths[1:]):
        ipa.append([round(cursor/24000, 5), phoneme, frames/40])
        cursor += frames*600
    wave = audio[start:end]
    if call:
        # One linear gain for the whole phrase. Measure only speech so a
        # longer breath cannot make the preceding word louder. Keep headroom
        # for consonant peaks and retain the entire trimmed waveform.
        voiced = audio[active]
        gain = min(2, .125 / np.sqrt(np.mean(voiced**2)), .96 / np.max(np.abs(voiced)))
        buf = np.rint(wave * (gain * 32767)).astype("<i2")
    else:
        gain = min(2, .125/max(.02, np.sqrt(np.mean(wave**2))))
        buf = (np.tanh(wave*gain)*32767).astype("<i2")
    result = {"pcm": base64.b64encode(buf).decode(), "ipa": ipa, "rate": 24000}
    if call:
        opening = _opening_sample(buf)
        if opening is not None:
            result["openingSample"] = opening
    return result


def synthesizer():
    if os.getenv("AVATAR_JUNE_ONNX_DIR"):
        from timed_kokoro import june_voice
        return june_voice(os.environ["AVATAR_JUNE_ONNX_DIR"], timed_clip)

    if os.getenv("AVATAR_ROOM") == "1" and os.getenv("AVATAR_ROOM_ONNX"):
        import importlib.util
        from pathlib import Path
        module = Path(os.environ["AVATAR_ROOM_ONNX"]).resolve(strict=True)
        spec = importlib.util.spec_from_file_location("companion_room_onnx", module)
        engine = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = engine
        spec.loader.exec_module(engine)
        return room_onnx(engine, Path(os.environ["AVATAR_VOICES"])/"af_heart.bin")

    from kokoro import KPipeline
    import torch
    torch.set_num_threads(int(os.getenv("AVATAR_TTS_THREADS", "4")))
    torch.set_num_interop_threads(1)
    us = KPipeline(lang_code="a", device="cpu", repo_id="hexgrad/Kokoro-82M")
    room_only = os.getenv("AVATAR_ROOM") == "1"
    uk = None if room_only else KPipeline(lang_code="b", model=us.model, repo_id="hexgrad/Kokoro-82M")
    voices = {}
    names = ("af_heart",) if room_only else ("af_heart", "am_michael", "bf_emma", "bm_george")
    for name in names:
        pipe = us if name[0] == "a" else uk
        path = os.path.join(os.environ.get("AVATAR_VOICES", ""), name+".pt")
        voices[name] = pipe, pipe.load_voice(path if os.path.isfile(path) else name)

    def synthesize(req):
        text = req["text"].strip()
        if not 0 < len(text) <= 320:
            raise ValueError("Invalid sentence")
        pipe, voice = voices[req["voice"]]
        result = next(iter(pipe(text, voice=voice, speed=1.06)))
        audio = result.audio.flatten().numpy()
        units = [c for c in result.phonemes if c in pipe.model.vocab]
        lengths = result.pred_dur.flatten().tolist()
        return timed_clip(audio, units, lengths)
    for name in voices:
        synthesize({"text": "Ready." if room_only else "The studio is ready.", "voice": name})
    return synthesize


def call_synthesizer():
    from timed_kokoro import call_voices
    return call_voices(os.environ["CALL_KOKORO"], timed_clip)


def call_motion():
    from call_motion import planner
    return planner(os.environ["CALL_MARA_MODELS"])


if __name__ == "__main__":
    run = {"asr": recognizer, "tts": synthesizer, "call": call_synthesizer, "motion": call_motion}[sys.argv[1]]()
    print('{"ready":true}', file=out, flush=True)
    for row in sys.stdin:
        t = time.monotonic()
        try:
            result = run(json.loads(row))
        except Exception as exc:
            result = {"error": type(exc).__name__}
        result["ms"] = round((time.monotonic()-t)*1000)
        print(json.dumps(result, separators=(",", ":")), file=out, flush=True)
