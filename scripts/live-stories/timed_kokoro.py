"""Offline June-only worker. No Hub calls, PyTorch checkpoint loader or synthetic warm-up."""
import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np


def _english():
    from misaki import en, espeak
    # Misaki may try a network install if the dictionary is missing.
    if not en.spacy.util.is_package("en_core_web_sm"):
        raise RuntimeError("Install en_core_web_sm offline first")
    return en.G2P(trf=False, british=True, fallback=espeak.EspeakFallback(british=True))


def _background_english():
    loader = ThreadPoolExecutor(max_workers=1)
    try:
        return loader.submit(_english)
    finally:
        # Finish the one submitted load and retire its thread. A context
        # manager here would block startup until the dictionary was ready.
        loader.shutdown(wait=False)


def _pronouncer():
    if os.getenv("AVATAR_JUNE_FAST_G2P") != "1":
        return _english()

    # Check the local package before serving even a provisional pronunciation.
    # Leave the heavier spaCy import and dictionary initialization off this path.
    from importlib.metadata import PackageNotFoundError, version
    try:
        version("en_core_web_sm")
    except PackageNotFoundError as exc:
        raise RuntimeError("Install en_core_web_sm offline first") from exc
    from misaki import espeak
    initial = espeak.EspeakG2P("en-gb")
    dictionary = _background_english()

    def pronounce(text):
        # Choose once per phrase. Propagate a failed dictionary load instead
        # of silently leaving the worker on the provisional pronunciation.
        engine = dictionary.result() if dictionary.done() else initial
        return engine(text)

    return pronounce


def june_voice(directory, encode):
    root = Path(directory)
    if not root.is_absolute():
        raise ValueError("Expected an absolute model directory")
    with (root / "tokenizer.json").open(encoding="utf8") as file:
        vocab = json.load(file)["model"]["vocab"]
    styles = np.fromfile(root / "voices/bf_emma.bin", dtype="<f4").reshape(510, 1, 256)
    if not np.isfinite(styles).all():
        raise ValueError("Invalid style pack")

    def load_model():
        import onnxruntime as ort
        options = ort.SessionOptions()
        options.intra_op_num_threads = max(1, min(8, int(os.getenv("AVATAR_TTS_THREADS", "4"))))
        options.inter_op_num_threads = 1
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")
        return ort.InferenceSession(str(root / "onnx/model.onnx"), sess_options=options,
                                    providers=["CPUExecutionProvider"])

    # numpy is already loaded before either thread imports its native extensions.
    with ThreadPoolExecutor(max_workers=1) as executor:
        model = executor.submit(load_model)
        pronounce = _pronouncer()
        session = model.result()
    if len(session.get_outputs()) != 2:
        raise ValueError("Expected Kokoro with phoneme durations")

    def synthesize(req):
        text = req["text"].strip()
        if not 0 < len(text) <= 320 or req["voice"] != "bf_emma":
            raise ValueError("Expected a short June phrase")
        units = [c for c in pronounce(text)[0] if c in vocab]
        if not 0 < len(units) <= len(styles):
            raise ValueError("Invalid phoneme count")
        audio, durations = session.run(None, {
            "input_ids": np.array([[0, *(vocab[c] for c in units), 0]], dtype=np.int64),
            "style": styles[len(units) - 1],
            "speed": np.array([1.06], dtype=np.float32),
        })
        # The generator renders a minimum of one 600-sample frame per token.
        frames = np.maximum(1, np.rint(durations.flatten()))
        if not np.isfinite(durations).all():
            raise ValueError("Invalid durations")
        return encode(audio.flatten(), units, frames.astype(int).tolist())

    return synthesize
