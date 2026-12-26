# Reuse June’s local Kokoro workers

The museum guide can connect to a separate speech process on the same machine. Restarting the guide leaves the pair running. Leave both socket settings unset to use the original in-process worker setup. Use Node 24 and a Unix host with filesystem sockets.

## Start before the first visitor

Install the offline Python dependencies and cached Kokoro assets described in the [local speech setup](../live-stories/README.md). Use the ordinary English voice packs, including British English `bf_emma`. Configure `AVATAR_TTS_PYTHON` and `AVATAR_VOICES` for that installation. The optional `AVATAR_TTS_THREADS` applies to each Python worker.

Run this from the repository root, in a shell without Hub credentials.

```sh
speech_dir=$(mktemp -d /tmp/june.XXXXXXXX)
export AVATAR_MUSEUM_SPEECH_SOCKET="$speech_dir/speech.sock"
node scripts/rooms/speechPool.mjs &
speech_pid=$!
```

Wait for `Museum speech pool ready`. The service starts two local workers, waits for one usable model and synthesizes a short test line before listening. The test audio is discarded. Initial preparation has a 60 second deadline. Check the listener without speaking or using an account.

```sh
curl --fail --silent --show-error --unix-socket "$AVATAR_MUSEUM_SPEECH_SOCKET" http://localhost/v1/health
```

Start the guide with your usual museum catalog and inference settings. Keep the same socket path in its environment. If using a separate terminal, give that terminal only the path and configure Hub credentials there through the normal guide setup. The speech process needs no credentials.

```sh
node scripts/rooms/guide-server.mjs "$MUSEUM_CATALOG"
```

The guide verifies the speech endpoint during startup and on its loopback `/health` check. Starting or restarting the guide does not run the synthetic speech line again. The model, speech, renderer and browser have different startup costs. Count the service preparation separately in performance reports. A warm speech restart does not measure the time to load Kokoro from storage.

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
