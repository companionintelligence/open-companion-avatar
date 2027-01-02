"""Offline timestamped voices for June and private calls. CPU by default."""
import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date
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


# Expand units only after a quantity. Leave paths, identifiers, dates and
# compound units we don't understand for the existing dictionary.
_UNITS = {
    "km/h": "kilometer", "mph": "mile", "km": "kilometer", "cm": "centimeter",
    "mm": "millimeter", "kg": "kilogram", "mg": "milligram", "ml": "milliliter",
    "ms": "millisecond", "sec": "second", "secs": "second", "min": "minute",
    "mins": "minute", "hr": "hour", "hrs": "hour",
}
_MEASURE = re.compile(
    r"(?<![\w./:-])(?:(\d+(?:\.\d+)?)[–-])?(\d+(?:\.\d+)?)\s*("
    + "|".join(_UNITS) + r"|mL)(?![\w/-])"
)


def _measure(m):
    first, last, symbol = m.groups()
    symbol = symbol.lower()
    amount = first + " to " + last if first else last
    # "Walk five kilometers" but "a five kilometer walk".
    adjective = (re.search(r"\ban?\s+$", m.string[:m.start()], re.I)
                 and re.match(r"\s+[a-z]", m.string[m.end():], re.I))
    unit = _UNITS[symbol] + ("" if last == "1" or adjective else "s")
    return amount + " " + unit + (" per hour" if symbol in ("km/h", "mph") else "")


_TIME = r"(2[0-3]|1\d|0\d|[1-9]):([0-5][0-9])(?:\s*([ap]\.?m))?"
_CLOCK = re.compile(r"(?<![\w:])" + _TIME + r"(?:\s*(–|-|to|until|and)\s*" + _TIME + r")?(?![\w:])", re.I)


def _clock(m):
    first, minute, suffix, join, second, other, ending = m.groups()
    # Require a clock cue or a meridiem. A video position can look exactly
    # like an appointment, including the second time in a range.
    prefix = m.string[:m.start()]
    if not (suffix or ending):
        if not re.search(r"\b(at|by|around|until|before|after|from|between|it['’]s|it is)\s+$", prefix, re.I):
            return m[0]
        if re.search(r"\b(pause|seek|rewind|resume|play|skip) (at|from)\s+$", prefix, re.I):
            return m[0]
    if (suffix and not 1 <= int(first) <= 12) or (ending and not 1 <= int(second) <= 12):
        return m[0]

    def read(hour, minute, suffix):
        hour = int(hour)
        if hour == 0 or hour > 12:
            if hour == 0 and minute == "00":
                return "midnight"
            hour, suffix = (12, "AM") if hour == 0 else (hour - 12, "PM")
        value = str(hour)
        if minute != "00":
            value += " oh " + minute[1] if minute.startswith("0") else " " + minute
        elif not suffix and not join:
            value += " o'clock"
        return value + (" " + suffix if suffix else "")

    result = read(first, minute, suffix)
    if join:
        result += " " + ("to" if join in ("–", "-") else join) + " " + read(second, other, ending)
    return result


_FRACTIONS = {"½": "a half", "1/2": "a half", "¼": "a quarter", "1/4": "a quarter",
              "¾": "three quarters", "3/4": "three quarters", "1/3": "one third", "2/3": "two thirds"}
_RECIPE = re.compile(
    r"(?<![\w./-])(?:(\d+)(?:\s+|(?=[½¼¾])))?(" + "|".join(_FRACTIONS)
    + r")\s+(cups?|teaspoons?|tablespoons?|hours?)\b"
)


def _fraction(m):
    whole, fraction, unit = m.groups()
    amount = _FRACTIONS[fraction]
    if whole:
        return whole + " and " + amount + " " + unit
    article = "an " if unit.startswith("h") else "a "
    return ("half " if amount == "a half" else amount + " of ") + article + unit.rstrip("s")


# Misaki reads an isolated price correctly but can join two prices into
# one number or lose the second denomination. Preserve its decimal handling.
_PRICE = r"(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?"
_PRICE_RANGE = re.compile(
    rf"(?<![\w./-])([$£€])({_PRICE})[-–]\1?({_PRICE})(?![\w/%-]|[.,]\d)"
)

_MONTHS = ("January", "February", "March", "April", "May", "June", "July", "August",
           "September", "October", "November", "December")
_CALENDAR = re.compile(
    r"\b(" + "|".join(_MONTHS) + r") +(\d{1,2})(?:,? +(\d{4}))?"
    r"(?=$|[.,?!;:](?!\d)| +at\b)"
)


def _calendar_day(m):
    month, day, year = m.groups()
    number = int(day)
    try:
        date(int(year or 2000), _MONTHS.index(month) + 1, number)
    except ValueError:
        return m[0]
    ordinal = "th" if 11 <= number <= 13 else {1: "st", 2: "nd", 3: "rd"}.get(number % 10, "th")
    return f"{month} {number}{ordinal}" + m[0][m.end(2) - m.start():]


def delivery(text, rate):
    """Change the reading only. The phone and dialog history keep the original text."""

    def temperature(m):
        first, number, unit = m.groups()
        scale = "Celsius" if unit == "C" else "Fahrenheit"
        amount = first + " to " + number if first else number
        return (re.sub(r"[-−]", "minus ", amount) +
                (" degree " if number.lstrip("-−") == "1" else " degrees ") + scale)

    def link(m):
        # Read the address out loud locally. Never resolve it.
        name = m[1].rstrip(".,!?")
        return name.replace(".", " dot ").replace("/", " slash ") + m[1][len(name):]

    # Decorative reactions after a complete sentence are otherwise pronounced
    # as their full Unicode name. Preserve symbols inside the sentence.
    text = re.sub(r"(?<=[.?!])(?:\s*(?:[🙂😊😁😄😀😉☺🤔👍👏🙌🙏]\ufe0f?[🏻-🏿]?|[:;]-?\)))+$", "", text)
    text = _PRICE_RANGE.sub(r"\1\2 to \1\3", text)
    text = _CALENDAR.sub(_calendar_day, text)
    text = _RECIPE.sub(_fraction, text)
    text = _MEASURE.sub(_measure, text)
    text = re.sub(r"https?://([\w./-]+)", link, text, flags=re.I)
    text = _CLOCK.sub(_clock, text)
    text = re.sub(r"(?<![\w:])(1[0-2]|[1-9])([ap]m)\b", r"\1 \2", text, flags=re.I)
    text = re.sub(r"(\d [ap]m)\s*[–-]\s*(?=\d{1,2} [ap]m\b)", r"\1 to ", text, flags=re.I)
    # Misaki can drop the entire number in a signed temperature or read a
    # range as two unrelated numbers. Expand before generating mouth cues.
    text = re.sub(r"(?<![\w.])(?:([-−]?\d+(?:\.\d+)?)\s*[–-]\s*)?([-−]?\d+(?:\.\d+)?)\s*°\s*([CF])\b",
                  temperature, text)
    text = re.sub(r"(?<![\w./:-])(\d+)-(?=\d+\s+(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b)",
                  r"\1 to ", text)
    text = re.sub(r"(?<=\d)\s*–\s*(?=\d)", " to ", text)
    text = re.sub(r"\be\.g\.(?=[\s,])", "for example", text, flags=re.I)
    text = re.sub(r"\bi\.e\.(?=[\s,])", "that is", text, flags=re.I)
    text = re.sub(r"(?<=\w)\s*[—–]\s*(?=\w)", ", ", text)
    text = re.sub(r"[!?]{2,}", lambda m: "?" if "?" in m[0] else "!", text)
    # Do not make the voice pronounce each dot. Keep an intentional pause
    # at the end of the clip, or let Kokoro shape it inside the phrase.
    text = re.sub(r"(?:\.{3,}|…)\s*(?=[?!])", "", text)
    hesitation = text.rstrip("\"'”’").endswith(("...", "…"))
    text = re.sub(r"(?:\.{3,}|…)\s*(?=\w)", ", ", text)
    text = re.sub(r"(?:\.{3,}|…)(?=[\"'”’]*$)", ".", text)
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
        session = ort.InferenceSession(str(root / "onnx/model.onnx"), sess_options=options,
                                       providers=["CPUExecutionProvider"])
        if len(session.get_outputs()) != 2:
            raise ValueError("Expected Kokoro with phoneme durations")

        def predict(ids, style, rate):
            return session.run(None, {
                "input_ids": ids, "style": style, "speed": np.array([rate], dtype=np.float32),
            })

        return predict

    def pronunciations():
        if calls:
            return {british: _english(british) for british in (False, True)}, None
        pronounce, after_clip = _pronouncer(cold)
        return {True: pronounce}, after_clip

    rocm = calls and os.getenv("CALL_KOKORO_ROCM")
    if rocm:
        # Import torch on the main worker thread before spaCy touches it.
        from call_kokoro_rocm import load
        predict = load(rocm, vocab)
        pronouncers, after_clip = pronunciations()
    else:
        with ThreadPoolExecutor(max_workers=1) as executor:
            model = executor.submit(load_model)
            pronouncers, after_clip = pronunciations()
            predict = model.result()

    def synthesize(req):
        text = req["text"].strip()
        voice = req["voice"]
        if not 0 < len(text) <= 320 or voice not in packs:
            raise ValueError("Expected a short phrase and a configured voice")
        rate = rates[voice]
        if calls:
            text, rate, tail = delivery(text, rate)
            # Shape timing inside Kokoro, so every mouth cue uses the
            # duration generated for this reading, including quiet speech.
            cadence = {None: (1., 1.), "bright": (1.045, .8), "direct": (1.025, .7),
                       "warm": (.98, 1.08), "calm": (.94, 1.3)}
            style = req.get("style")
            if style not in cadence:
                raise ValueError("Unknown delivery style")
            speed, pause = cadence[style]
            rate *= speed
            tail = round(tail * pause)
        styles = packs[voice]
        pronounce = pronouncers[voice.startswith("b")]
        units = [c for c in pronounce(text)[0] if c in vocab]
        # Misaki consumes the final period in e.g. "8 a.m." and "the U.S."
        # Restore its sentence contour before Kokoro generates audio and cues.
        if (calls and 0 < len(units) < len(styles) and "." in vocab
                and units[-1] != "." and re.search(r"\b(?:[a-z]\.){2,}$", text, re.I)):
            units.append(".")
        if not 0 < len(units) <= len(styles):
            raise ValueError("Invalid phoneme count")
        ids = np.array([[0, *(vocab[c] for c in units), 0]], dtype=np.int64)
        audio, durations = predict(ids, styles[len(units) - 1], rate)
        # The generator renders a minimum of one 600-sample frame per token.
        frames = np.maximum(1, np.rint(durations.flatten()))
        if not np.isfinite(durations).all():
            raise ValueError("Invalid durations")
        lengths = frames.astype(int).tolist()
        if calls:
            return encode(audio.flatten(), units, lengths, tail=tail, call=True)
        clip = encode(audio.flatten(), units, lengths)
        if after_clip is not None:
            after_clip()
        return clip

    return synthesize
