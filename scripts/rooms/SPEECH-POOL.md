# Reuse June’s local Kokoro workers

The museum guide can connect to a separate speech process on the same machine. Restarting the guide leaves the pair running. Leave both socket settings unset to use the original in-process worker setup. Use Node 26 and a Unix host with filesystem sockets.

## Start before the first visitor

Install the offline Python dependencies and cached Kokoro assets described in the [local speech setup](../live-stories/README.md). Use the ordinary English voice packs, including British English `bf_emma`. Configure `AVATAR_TTS_PYTHON` and `AVATAR_VOICES` for that installation. The optional `AVATAR_TTS_THREADS` applies to each Python worker.

Run this from the repository root, in a shell without Hub credentials.

```sh
speech_dir=$(mktemp -d /tmp/june.XXXXXXXX)
export AVATAR_MUSEUM_SPEECH_SOCKET="$speech_dir/speech.sock"
node scripts/rooms/speechPool.mjs &
speech_pid=$!
```

Wait for `Museum speech pool ready`. By default the service starts two local workers, waits for one usable model and synthesizes a short test line before listening. The test audio is discarded. Initial preparation has a 60 second deadline. Check the listener without speaking or using an account.

```sh
curl --fail --silent --show-error --unix-socket "$AVATAR_MUSEUM_SPEECH_SOCKET" http://localhost/v1/health
```

Start the guide with your usual museum catalog and inference settings. Keep the same socket path in its environment. If using a separate terminal, give that terminal only the path and configure Hub credentials there through the normal guide setup. The speech process needs no credentials.

```sh
node scripts/rooms/guide-server.mjs "$MUSEUM_CATALOG"
```

The guide verifies the speech endpoint during startup and on its loopback `/health` check. Starting or restarting the guide does not run the synthetic speech line again. The model, speech, renderer and browser have different startup costs. Count the service preparation separately in performance reports. A warm speech restart does not measure the time to load Kokoro from storage.

## Start the guide and pool together

For concurrent launch, create the private directory first, set the same absolute socket path in both shells and set `AVATAR_MUSEUM_EARLY_SCENE=1` in the guide shell. Start both processes. The guide serves the scene and local safety responses while waiting for a pool. Its initial speech check allows up to 45 seconds for an absent or binding socket. Only a mode 0600 socket owned by the current user can receive a probe. The guide can wait through the brief owner-only 0700 bind state before the pool sets final permissions.

The guide stops polling as soon as a configured pool passes the check. Unsafe paths and malformed health responses fail that endpoint immediately. The startup wait never retries a speech submission or a later health check. Leave early scene mode unset for the original immediate startup check. See the [socket startup and alias tests](speechPool.test.mjs) and [guide startup tests](guideStartup.test.mjs).

## Optional second pool

Start a second copy of the service in its own shell using the same setup, voice and a separate private directory. Keep the first path in `AVATAR_MUSEUM_SPEECH_SOCKET` and set `AVATAR_MUSEUM_SPEECH_BACKUP_SOCKET` to the second absolute path **only in the guide shell**. Both directories must exist. A backup without a primary or two paths to the same endpoint are refused.

The guide needs one healthy pool at startup and on health checks. It gives the primary 75 ms, tries the spare earlier on failure and cancels the losing request. Only the validated speech clip and its own timings are returned. This can run four local Kokoro workers in total. Stop each pool separately. See the [guide failover tests](speechPool.test.mjs).

## Scope and recovery

- Create a fresh mode 0700 directory per service. The socket is mode 0600. Both must belong to the current user. Use an absolute path and keep the resolved path within 102 bytes. The launcher refuses an occupied path. An absent or unsafe configured socket never starts replacement workers inside the guide.
- Only the existing voice and text go to the local pair. Text is limited to 320 characters. There are at most four active jobs and twelve open connections. Each job has a 20 second deadline. A disconnected visitor cancels the request. The serial worker still drains a submitted result before accepting the next response.
- A malformed sound or phoneme clock cannot win the race. The guide receives the selected worker’s 24 kHz PCM and IPA timings together and uses its existing WAV and viseme conversion. No browser, external voice provider or inference credential is needed by the speech service.
- The speech service retires its own worker if startup takes over 60 seconds or a submitted line takes over 20 seconds to drain, even after a client disconnect. A surviving worker can continue serving requests. Losing both workers terminates the service. Supervise the service to restart it after a failure.
- Stop the guide independently as usual. To retire this pair, use the following commands only in the shell that launched the still-running service. A normal stop removes the socket and signals its own Python workers.

```sh
kill -TERM "$speech_pid"
wait "$speech_pid"
rmdir "$speech_dir"
unset AVATAR_MUSEUM_SPEECH_SOCKET
```

If the service has already crashed and left a socket behind, use a fresh directory for recovery. Restart the guide with the new path. Do not remove or replace an endpoint that could belong to another service.

Run the offline checks with `pnpm exec vitest run scripts/rooms/speechPool.test.mjs scripts/live-stories/voiceFailover.test.mjs`. The [pool tests](speechPool.test.mjs) use synthetic audio to verify worker reuse, timing fidelity, failover, permissions, malformed requests, overload and cancellation.

## Optional timed ONNX worker for June

The pool can run a smaller Python environment without PyTorch. Install Python 3.12, NumPy, onnxruntime 1.23.2, misaki 0.9.4, num2words, spaCy 3.8, its matching en_core_web_sm 3.8.0 package, phonemizer-fork and espeakng-loader in a separate environment. Install the dictionary before starting. A missing dictionary stops startup. Misaki uses British pronunciation with an eSpeak fallback for unknown words.

Provision these files from [the pinned timestamped Kokoro export](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/tree/dd4401a9add81ac692d20e240d22ec9dda82cc29) into an operator-owned directory outside the repository. Preserve the paths and verify SHA-256 before switching. The application ships no weights and makes no model downloads at runtime.

| File | SHA-256 |
| --- | --- |
| onnx/model.onnx | `651ea8291843a92276a4a003581a215cb07d15e47dde6fcfb1b768f9a1682054` |
| tokenizer.json | `77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34` |
| voices/bf_emma.bin | `669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73` |

Set these only on the dedicated museum speech process, before the launch command above. Leave the original multi-voice environment intact.

```sh
export AVATAR_TTS_PYTHON=/absolute/path/to/june-venv/bin/python
export AVATAR_JUNE_ONNX_DIR=/absolute/path/to/kokoro
export AVATAR_TTS_THREADS=6 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
```

The timestamped worker selects the voice style by phoneme count, retains both boundary tokens and verifies the total number of 600-sample frames against the waveform. The worker itself waits for its first request. The pool sends a test line before binding. In the default pair, the second worker receives a request after 340 ms or immediately if the first worker fails validation. The standard pool retains 75 ms. Avoid enabling this on multi-speaker sessions. On those paths a request for another voice will fail.

### Direct startup for a single guide

For a fresh private guide using the timed ONNX files above, leave both socket variables unset. Launch once at the start of the visit so the visitor can speak while the worker loads.

```sh
AVATAR_MUSEUM_EARLY_SCENE=1 AVATAR_MUSEUM_SPEECH_MODE=progressive \
  node scripts/rooms/guide-server.mjs "$MUSEUM_CATALOG"
```

The [direct worker test](speechPool.test.mjs) checks that startup skips the pool's synthetic phrase and validates the first real reply. Here readiness means that the worker loaded. Check a spoken response separately before relying on this mode. Leaving the mode unset preserves the original direct worker configuration. When using an external socket, set the speech mode on the pool process instead.

### Optional single worker for a fresh session

For a session that starts a new speech process, set `AVATAR_MUSEUM_SPEECH_MODE` in the speech process shell **before** launching the pool. All single-worker modes require the absolute `AVATAR_JUNE_ONNX_DIR` above. Use a fresh private socket directory for each launch.

| Mode | Workers | Pronunciation |
| --- | --- | --- |
| `paired` or unset | Two | Wait for the full dictionary. A second worker can handle a slow or invalid reply. |
| `single` | One | Wait for the full dictionary. Load only one copy of the model. |
| `progressive` | One | Use British eSpeak for early phrases while Misaki loads the full English dictionary. |
| `progressive-cold` | One | Use British eSpeak for the first phrase and start loading Misaki only after that clip is encoded. |

For example, run `export AVATAR_MUSEUM_SPEECH_MODE=progressive` after configuring the ONNX environment. To restore the default pair, unset this variable and restart the pool. The [pool tests](speechPool.test.mjs) check worker counts, startup validation, environment isolation and the socket contract. In each single-worker mode, a failed worker ends the service. A supervisor must restart it.

For a private guide that loads recognition, voice and language models together, try `AVATAR_MUSEUM_SPEECH_MODE=progressive-cold`. This option lets ONNX Runtime workers poll for tasks during synthesis and asks them to stop polling between runs. It can increase CPU use during synthesis. Compare the same voice on the target host before enabling it. The [worker tests](../live-stories/test_timed_kokoro.py) verify dictionary timing and [pool tests](speechPool.test.mjs) verify that only this mode sets the cold-start option. A socket pool's initial test line counts as its first clip. To measure a genuinely fresh voice, use a direct worker with both socket variables unset.

Each progressive mode uses the same Kokoro voice and timed waveform. Pronunciation of names or abbreviations may change between phrases. A missing dictionary package prevents startup. A dictionary load error after startup fails subsequent synthesis requests. Verify a spoken phrase as well as health when testing deployment. See the [timed worker tests](../live-stories/test_timed_kokoro.py).

To benchmark startup during a visitor question, start the pool as the recorded question begins. Wait for the ready signal before connecting the guide. Include any remaining launch delay in the measured gap from the visitor’s last audible sample to June’s first. Record process launch, socket readiness, first response audio and model residency separately. This distinguishes a fresh speech worker from a full inference restart.

For offline tests run `python3 -m unittest test_speech test_timed_kokoro` from `scripts/live-stories`. Exercise the socket with `pnpm exec vitest run scripts/rooms/speechPool.test.mjs` from the repository root. Before switching services, run a separate pair in a different private directory. Compare the same short and long sentences against the existing pair. Verify non-silent audio, identical phoneme order and the continuous clock, then test a real client. To roll back, unset the ONNX directory, restore the original Python launcher and thread settings, restart only this service and verify health and a spoken sentence again.

See [June latency measurements and release criteria](../../docs/interaction/latency.md) for the difference between a worker restart and a fully cold conversation.
