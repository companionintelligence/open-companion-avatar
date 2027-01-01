"""Offline timestamped voices for June and private calls. No Hub calls, PyTorch checkpoint loader or synthetic warm-up."""
import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np


def _english(british=True):
    from misaki import en, espeak
    # Misaki may try a network install if the dictionary is missing.
    if not en.spacy.util.is_package("en_core_web_sm"):
        raise RuntimeError("Install en_core_web_sm offline first")
    return en.G2P(trf=False, british=british, fallback=espeak.EspeakFallback(british=british))


def _background_english():
    loader = ThreadPoolExecutor(max_workers=1)
    try:
        return loader.submit(_english)
    finally:
        # Finish the one submitted load and retire its thread. A context
        # manager here would block startup until the dictionary was ready.
        loader.shutdown(wait=False)


def _pronouncer(cold):
    if os.getenv("AVATAR_JUNE_FAST_G2P") != "1":
        return _english(), None

    # Check the local package before serving even a provisional pronunciation.
    # Leave the heavier spaCy import and dictionary initialization off this path.
    from importlib.metadata import PackageNotFoundError, version
    try:
        version("en_core_web_sm")
    except PackageNotFoundError as exc:
        raise RuntimeError("Install en_core_web_sm offline first") from exc
    from misaki import espeak
    initial = espeak.EspeakG2P("en-gb")
    # The cold worker also starts recognition and loads model weights at
    # speech onset. Opt in to keeping spaCy off that first clip's CPU budget.
    dictionary = None if cold else _background_english()

    def after_clip():
        nonlocal dictionary
        if dictionary is None:
            dictionary = _background_english()

    def pronounce(text):
        # Choose once per phrase. Propagate a failed dictionary load instead
        # of silently leaving the worker on the provisional pronunciation.
        engine = dictionary.result() if dictionary is not None and dictionary.done() else initial
        return engine(text)

    return pronounce, after_clip if cold else None


def june_voice(directory, encode):
    return _bank(directory, encode, {"bf_emma": 1.06}, False)


def delivery(text, rate):
    """Change the reading only. The phone and dialog history keep the original text."""
    def clock(m):
        hour, minute, suffix = m.groups()
        # Without a meridiem, require a time cue. Leave ratios and scores alone.
        if not suffix and not re.search(
            r"\b(at|by|around|until|before|after|from|it['’]s|it is)\s+$", m.string[:m.start()], re.I
        ):
            return m[0]
        hour = str(int(hour))
        if minute == "00":
            return hour + (" " + suffix if suffix else " o'clock")
        value = hour + (" oh " + minute[1] if minute.startswith("0") else " " + minute)
        return value + (" " + suffix if suffix else "")

    def temperature(m):
        sign, number, unit = m.groups()
        scale = "Celsius" if unit == "C" else "Fahrenheit"
        return (("minus " if sign else "") + number +
                (" degree " if number == "1" else " degrees ") + scale)

    def link(m):
        # Read the address out loud locally. Never resolve it.
        name = m[1].rstrip(".,!?")
        return name.replace(".", " dot ").replace("/", " slash ") + m[1][len(name):]

    text = re.sub(r"https?://([\w./-]+)", link, text, flags=re.I)
    text = re.sub(r"(?<![\w:])(1[0-2]|0?[1-9]):([0-5][0-9])(?:\s*([ap]\.?m))?(?![\w:])",
                  clock, text, flags=re.I)
    text = re.sub(r"\b(1[0-2]|[1-9])([ap]m)\b", r"\1 \2", text, flags=re.I)
    # Misaki can drop the entire number in a signed temperature or read a
    # range as two unrelated numbers. Expand before generating mouth cues.
    text = re.sub(r"(?<=\d)\s*–\s*(?=\d)", " to ", text)
    text = re.sub(r"(?<![\w.])([-−]?)(\d+(?:\.\d+)?)\s*°\s*([CF])\b", temperature, text)
    text = re.sub(r"\be\.g\.(?=\s)", "for example", text, flags=re.I)
    text = re.sub(r"\bi\.e\.(?=\s)", "that is", text, flags=re.I)
    text = re.sub(r"(?<=\w)\s*[—–]\s*(?=\w)", ", ", text)
    text = re.sub(r"[!?]{2,}", lambda m: "?" if "?" in m[0] else "!", text)
    # Do not make the voice pronounce each dot. Keep an intentional pause
    # at the end of the clip, or let Kokoro shape it inside the phrase.
    hesitation = text.endswith(("...", "…"))
    text = re.sub(r"(?:\.{3,}|…)\s*(?=\w)", ", ", text)
    text = re.sub(r"(?:\.{3,}|…)$", ".", text)
    # Guide the model's own durations rather than stretching completed PCM.
    # Short connective clauses take less of a breath than sentence breaks.
    last = text.rstrip("\"'”’").rstrip()[-1:]
    if hesitation:
        return text, rate * .96, 5760
    if last == ",":
        return text, rate * 1.015, 1440
    if last in (":", ";"):
        return text, rate, 2760
    if last == "?":
        return text, rate * .975, 4080
    if last == "!":
        return text, rate * 1.035, 3600
    return text, rate, 3600


def call_voices(directory, encode):
    # Voice pack names are fixed locally. A caller cannot supply an asset path.
    return _bank(directory, encode, {
        "af_heart": 1.02, "am_michael": 1.04, "bf_emma": 1.0,
        "bm_george": 1.03, "af_bella": 1.01,
    }, True)


def _bank(directory, encode, rates, calls):
    root = Path(directory)
    if not root.is_absolute():
        raise ValueError("Expected an absolute model directory")
    with (root / "tokenizer.json").open(encoding="utf8") as file:
        vocab = json.load(file)["model"]["vocab"]
    packs = {}
    for name in rates:
        styles = np.fromfile(root / "voices" / (name + ".bin"), dtype="<f4").reshape(510, 1, 256)
        if not np.isfinite(styles).all():
            raise ValueError("Invalid style pack")
        packs[name] = styles

    cold = (not calls and os.getenv("AVATAR_JUNE_FAST_G2P") == "1"
            and os.getenv("AVATAR_JUNE_COLD_START") == "1")

    def load_model():
        import onnxruntime as ort
        if calls and hasattr(ort, "disable_telemetry_events"):
            ort.disable_telemetry_events()
        options = ort.SessionOptions()
        options.intra_op_num_threads = max(1, min(16 if calls else 8, int(os.getenv("AVATAR_TTS_THREADS", "4"))))
        options.inter_op_num_threads = 1
        if cold:
            # Let active inference threads pick up small synthesis tasks
            # quickly. Suspend polling between requests on this shared host.
            options.add_session_config_entry("session.intra_op.allow_spinning", "1")
            options.add_session_config_entry("session.force_spinning_stop", "1")
        elif not calls:
            options.add_session_config_entry("session.intra_op.allow_spinning", "0")
        return ort.InferenceSession(str(root / "onnx/model.onnx"), sess_options=options,
                                    providers=["CPUExecutionProvider"])

    # numpy is already loaded before either thread imports its native extensions.
    with ThreadPoolExecutor(max_workers=1) as executor:
        model = executor.submit(load_model)
        if calls:
            pronouncers = {british: _english(british) for british in (False, True)}
        else:
            pronounce, after_clip = _pronouncer(cold)
            pronouncers = {True: pronounce}
        session = model.result()
    if len(session.get_outputs()) != 2:
        raise ValueError("Expected Kokoro with phoneme durations")

    def synthesize(req):
        text = req["text"].strip()
        voice = req["voice"]
        if not 0 < len(text) <= 320 or voice not in packs:
            raise ValueError("Expected a short phrase and a configured voice")
        rate = rates[voice]
        if calls:
            text, rate, tail = delivery(text, rate)
        styles = packs[voice]
        pronounce = pronouncers[voice.startswith("b")]
        units = [c for c in pronounce(text)[0] if c in vocab]
        if not 0 < len(units) <= len(styles):
            raise ValueError("Invalid phoneme count")
        audio, durations = session.run(None, {
            "input_ids": np.array([[0, *(vocab[c] for c in units), 0]], dtype=np.int64),
            "style": styles[len(units) - 1],
            "speed": np.array([rate], dtype=np.float32),
        })
        # The generator renders a minimum of one 600-sample frame per token.
        frames = np.maximum(1, np.rint(durations.flatten()))
        if not np.isfinite(durations).all():
            raise ValueError("Invalid durations")
        lengths = frames.astype(int).tolist()
        if calls:
            return encode(audio.flatten(), units, lengths, tail=tail)
        clip = encode(audio.flatten(), units, lengths)
        if after_clip is not None:
            after_clip()
        return clip

    return synthesize
