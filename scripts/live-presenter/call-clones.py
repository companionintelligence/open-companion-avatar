"""English Chatterbox Turbo, CPU only. Read owner-approved WAVs once at startup."""

import base64
import hashlib
import json
import sys
import wave
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

# ResembleAI/chatterbox-turbo-ONNX at d21799bd0354adb85e348b8a0442a8405110a2cf.
# Pin the int8 and q4 graphs, external tensor files and tokenizer before loading any graph.
SHA = {
    "tokenizer.json": "3f04e34bea22f9144d1a19151154095bc9ce0430bf421304f5797e716288a906",
    "onnx/conditional_decoder_quantized.onnx": "2af3b150196d9d559cd3c91e03da80eb27a466032369dc2b57ea729cddad3ebb",
    "onnx/conditional_decoder_quantized.onnx_data": "4918ca09e05e41d2b4aa1ace6201d1cd911ffc58a42801002bab177d495cfe0a",
    "onnx/embed_tokens_quantized.onnx": "0efe1bc01c2c48a98425a74444fd9887924d887f922c2722a6ec961ebb9e1db6",
    "onnx/embed_tokens_quantized.onnx_data": "9025d04c124899823124b1d7bb7069b1f535fb8a6c2d88f97520eb6fecced986",
    "onnx/language_model_q4.onnx": "b39d03d3f8b943b9e60c6fce3fb41191dbc1df4589f913291db1e214eef669b1",
    "onnx/language_model_q4.onnx_data": "2c029dc0acf48752473d8c74c72b5ceaaad76b9886fe106eaf2022142d5b5d5e",
    "onnx/speech_encoder_quantized.onnx": "5b6f15870a43cf97892df86fc550a0ef4763522d527cde72b2a4316f80a34de4",
    "onnx/speech_encoder_quantized.onnx_data": "d59861fb55e806fbeee731da9d4f8ff819fb5735de5d15e262d902594ee4dbb6",
}

RATE = 24_000
BEGIN, END, QUIET = 6561, 6562, 4299


def recording(path):
    with wave.open(path, "rb") as wav:
        n = wav.getnframes()
        if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) != (1, 2, RATE):
            raise ValueError("Expected mono 24 kHz PCM16")
        if not RATE * 5 <= n <= RATE * 15:
            raise ValueError("Expected five to fifteen seconds of reference audio")
        samples = np.frombuffer(wav.readframes(n), dtype="<i2").astype(np.float32) / 32768
        if samples.size != n or samples.std() < 0.003:
            raise ValueError("Empty or incomplete recording")
        return samples[None]


def load(root, paths):
    for name, digest in SHA.items():
        with (root / name).open("rb") as source:
            if hashlib.file_digest(source, "sha256").hexdigest() != digest:
                raise ValueError("Unexpected Chatterbox export")
    ort.disable_telemetry_events()
    options = ort.SessionOptions()
    options.intra_op_num_threads = 8
    options.inter_op_num_threads = 1
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")

    def graph(name):
        suffix = "_q4" if name == "language_model" else "_quantized"
        return ort.InferenceSession(
            str(root / "onnx" / (name + suffix + ".onnx")), options, providers=["CPUExecutionProvider"]
        )

    tokenizer = Tokenizer.from_file(str(root / "tokenizer.json"))
    encoder = graph("speech_encoder")
    prompts = [encoder.run(None, {"audio_values": recording(path)}) for path in paths]
    del encoder
    embed, model, decoder = (graph(name) for name in ("embed_tokens", "language_model", "conditional_decoder"))

    def generate(voice, text):
        if type(voice) is not int or not 0 <= voice < len(prompts) or not 0 < len(text) <= 320:
            raise ValueError("Unknown voice or invalid line")
        features, prefix, speaker, context = prompts[voice]
        tokens = tokenizer.encode(text).ids
        if not 0 < len(tokens) <= 384:
            raise ValueError("Unexpected token length")
        # Each utterance gets a fresh decoding cache. Only the reference features persist.
        history = {i.name: np.zeros((1, 16, 0, 64), np.float32)
                   for i in model.get_inputs() if i.name.startswith("past_key_values.")}
        speech = [BEGIN]
        offset = 0
        for _ in range(512):
            hidden = embed.run(None, {"input_ids": np.array([tokens], dtype=np.int64)})[0]
            if not offset:
                hidden = np.concatenate((features, hidden), axis=1)
            end = offset + hidden.shape[1]
            logits, *present = model.run(None, {
                "inputs_embeds": hidden,
                "attention_mask": np.ones((1, end), np.int64),
                "position_ids": np.arange(offset, end, dtype=np.int64)[None],
                **history,
            })
            scores = logits[0, -1]
            old = scores[speech]
            scores[speech] = np.where(old > 0, old / 1.2, old * 1.2)
            token = int(np.argmax(scores))
            if token == END:
                break
            speech.append(token)
            tokens, offset = [token], end
            history = dict(zip(history, present, strict=True))
        else:
            raise ValueError("Overlong speech")
        if len(speech) == 1:
            raise ValueError("No generated speech")
        codes = np.array([speech[1:] + [QUIET] * 3], dtype=np.int64)
        audio = decoder.run(None, {
            "speech_tokens": np.concatenate((prefix, codes), axis=1),
            "speaker_embeddings": speaker,
            "speaker_features": context,
        })[0].reshape(-1)
        if not 0 < audio.size <= 30 * RATE or not np.isfinite(audio).all() or np.max(np.abs(audio)) < 0.001:
            raise ValueError("Invalid speech")
        return base64.b64encode(np.rint(audio.clip(-1, 1) * 32767).astype("<i2")).decode("ascii")

    return generate


def start():
    config = json.loads(sys.stdin.buffer.readline(65_536))
    speak = load(Path(config["models"]), config["paths"])
    print('{"ready":true}', flush=True)
    for line in sys.stdin.buffer:
        try:
            print(json.dumps({"pcm": speak(**json.loads(line))}), flush=True)
        except Exception:
            print('{"error":true}', flush=True)


if __name__ == "__main__":
    start()
