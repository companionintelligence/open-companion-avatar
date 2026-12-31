"""Offline June worker with opt-in Pocket presets. No Hub calls, PyTorch checkpoint loader or synthetic warm-up."""
import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np


def _american(en, espeak, british):
    # Misaki 0.9.4 loads the same spaCy English tagger for both dialects.
    # This worker processes one request at a time. Share only the tagger,
    # keeping US lexicon and eSpeak fallback distinct even for unknown words.
    fallback = espeak.EspeakFallback(british=False)
    fields = {"version", "british", "nlp", "lexicon", "fallback", "unk"}
    if getattr(british, "__dict__", {}).keys() == fields and hasattr(en, "Lexicon"):
        from copy import copy
        american = copy(british)
        american.british = False
        american.lexicon = en.Lexicon(british=False)
        american.fallback = fallback
        return american
    # A different Misaki layout must use its own constructor.
    return en.G2P(trf=False, british=False, fallback=fallback)


def june_voice(directory, encode):
    root = Path(directory)
    if not root.is_absolute():
        raise ValueError("Expected an absolute model directory")
    with (root / "tokenizer.json").open(encoding="utf8") as file:
        vocab = json.load(file)["model"]["vocab"]
    styles = np.fromfile(root / "voices/bf_emma.bin", dtype="<f4").reshape(510, 1, 256)
    if not np.isfinite(styles).all():
        raise ValueError("Invalid style pack")

    voices = {"bf_emma": styles}
    if os.getenv("HALO_POCKET") == "1":
        for key in ("af_heart", "am_michael"):
            data = np.fromfile(root / "voices" / (key + ".bin"), dtype="<f4").reshape(510, 1, 256)
            if not np.isfinite(data).all():
                raise ValueError("Invalid Pocket style")
            voices[key] = data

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
        from misaki import en, espeak
        # Without this preflight Misaki can try a network install at runtime.
        if not en.spacy.util.is_package("en_core_web_sm"):
            raise RuntimeError("Install en_core_web_sm offline first")
        pronounce = en.G2P(trf=False, british=True, fallback=espeak.EspeakFallback(british=True))
        american = _american(en, espeak, pronounce) if len(voices) > 1 else None
        session = model.result()
    if len(session.get_outputs()) != 2:
        raise ValueError("Expected Kokoro with phoneme durations")

    def synthesize(req):
        text = req["text"].strip()
        if not 0 < len(text) <= 320 or req["voice"] not in voices:
            raise ValueError("Expected a short June phrase")
        styles = voices[req["voice"]]
        speak = american if req["voice"].startswith("a") else pronounce
        units = [c for c in speak(text)[0] if c in vocab]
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
