# Optional local voices

Leave `CALL_CLONES` unset for ordinary calls. With this feature enabled, anyone
allowed to call this host can see the configured labels and use those voices
for replies. Only configure references with explicit permission for this use.
The host requires an affirmative flag for every recording. This cannot verify
identity or consent. Tell listeners that the speech is synthetic. This worker
doesn't add a watermark.

The [contract tests](call-clones.test.mjs) cover the default, allowlist,
consent, input bounds and interruptions. The [hardware check](call-clones/check.mjs)
exercises the [offline worker](call-clones.py) with a real configuration.
This English-only CPU option synthesizes a whole line before playback. Use
the default voice when optimizing call latency. The hardware check measures
generation time and validates audio, without rating voice similarity.

## Install on the host

The following setup downloads dependencies and [pinned Chatterbox Turbo ONNX
weights](https://huggingface.co/ResembleAI/chatterbox-turbo-ONNX/tree/d21799bd0354adb85e348b8a0442a8405110a2cf)
once. Install `uv`, the Hugging Face `hf` CLI and FFmpeg first. Use a private
directory outside the checkout, web root and synced folders.

```sh
umask 077
work="$HOME/.local/share/companion-avatar/local-voices"
mkdir -p "$work"
uv venv --python 3.12 "$work/venv"
uv pip install --python "$work/venv/bin/python" numpy==2.5.4 onnxruntime==1.31.1 tokenizers==0.22.2
hf download ResembleAI/chatterbox-turbo-ONNX \
  --revision d21799bd0354adb85e348b8a0442a8405110a2cf \
  --include 'tokenizer.json' \
  --include 'onnx/conditional_decoder_quantized.onnx*' \
  --include 'onnx/speech_encoder_quantized.onnx*' \
  --include 'onnx/embed_tokens_quantized.onnx*' \
  --include 'onnx/language_model_q4.onnx*' \
  --local-dir "$work/models"
```

Choose five to fifteen seconds of clean solo speech. For a synthetic test
fixture, use FFmpeg with the Flite filter.

```sh
ffmpeg -f lavfi -i 'flite=text=The yellow kite drifted just beyond the oak tree. Rain fell lightly on the path and everyone waited by the gate.:voice=slt' \
  -ar 24000 -ac 1 -c:a pcm_s16le "$work/reference.wav"
```

For a permitted recording, convert your chosen excerpt instead.

```sh
ffmpeg -i /absolute/path/approved-excerpt.wav -ac 1 -ar 24000 -c:a pcm_s16le "$work/reference.wav"
```

Write `$work/voices.json` with absolute paths. Use one to eight unique
labels up to 32 characters starting with an English letter. Use only
letters, digits, spaces and hyphens. Keep identifying information out of labels.

```json
{
  "python": "/absolute/path/local-voices/venv/bin/python",
  "models": "/absolute/path/local-voices/models",
  "voices": [
    { "name": "Local Test", "wav": "/absolute/path/local-voices/reference.wav", "consent": true }
  ]
}
```

## Check and enable

From the repository root, run the tests and check the first configured voice.
The first timed line includes the wait for an interrupted job to drain.
The check prints timings without saving generated audio.

```sh
node --test scripts/live-presenter/call-clones.test.mjs
CALL_CLONES="$work/voices.json" node scripts/live-presenter/call-clones/check.mjs
```

To enable, set `CALL_CLONES` to that absolute JSON path in the call host's
environment and restart the host. The worker verifies model hashes and reads
all configured references at startup. Only the host operator can set paths.
If consent is withdrawn, stop the host, remove the entry or unset
`CALL_CLONES` entirely, and restart before accepting calls. Remove the
reference and any private copies as agreed with the speaker.
