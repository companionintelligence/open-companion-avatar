# Offline English dictation in Android Pocket

This optional pack adds offline English microphone input to the ARM64 Android [Pocket build](../README.md). Select Pocket, then tap the microphone. On first use Android may ask for microphone permission. The bundled [Vosk](https://alphacephei.com/vosk/) model is prepared in app-private storage. Leave the mic off to type. Missing assets, a denied permission or a disconnected input leave typing available. Switching between local and network speech disarms the microphone.

## How a turn works

When local Pocket speech is selected, the Android shell can call `PocketMic.prepare({})` once. This opens one empty recognizer on the decoder queue. It never checks microphone permission, opens an audio source or records audio. A duplicate request or a request during a session returns `{ ready: false }` and leaves that session alone. The app can start immediately without waiting for preparation. If no recognizer was prepared, the worker opens one on demand.

An unused recognizer expires after 30 seconds. Leaving the page, pausing the app or destroying the activity releases it earlier. A permission dialog may briefly pause the activity before recording starts. In that case the recognizer remains available until the user responds, the timer expires or the activity stops. The first session claims the empty decoder and closes it at teardown. Audio history and transcripts never carry over to another session.

1. The [app controller](../../core/src/services/stt/pocketMic.ts) subscribes to `voice` and calls `PocketMic.start({ session })` with a fresh random ID. [PocketMic](../../../apps/mobile/android/app/src/main/java/com/companionintelligence/avatar/PocketMic.java) is registered only in a native Pocket build and accepts starts from the foreground bundled app at `https://localhost/`. It resolves with `{ ready: true }` once the local decoder and recorder are running.
2. An Android audio thread reads 20 ms frames of 16 kHz mono PCM from AudioRecord. A separate worker runs [voice detection](../../../apps/mobile/android/app/src/main/java/com/companionintelligence/avatar/PocketEndpoint.java) and Vosk. The detector tracks background volume and retains up to 240 ms of input so the first consonant reaches the decoder. A full three-second queue ends capture with an error to avoid silently losing words.
3. Each event includes a session ID, turn number and type. A tentative `start` can end in a `misfire`. Only sustained sound with evidence of voicing triggers `confirmed` for interruption. A short word may produce an `end` with final text even without confirmation. Sustained speech normally closes after 280 ms of quiet. Short or hesitant speech gets 480 ms. The WebView receives no microphone frames or partial words.
4. Call `PocketMic.stop({ session })` and remove the listener when finished. Pausing, navigating away or destroying the activity stops active capture. An obsolete stop or permission result cannot take over a newer session.

## Recognition timing

The detector sees every 20 ms frame. The decoder normally receives four frames (80 ms) per Vosk call. When a new packet begins, the worker checks how many frames already wait behind the current one. Seven waiting frames allow an eight-frame packet (160 ms) and eleven allow a twelve-frame packet (240 ms). The worker never waits for future input to enlarge a packet. It flushes the final partial packet immediately without padding and clears remaining samples on cancellation. [Packet and endpoint tests](../../../apps/mobile/android/app/src/test/java/com/companionintelligence/avatar/PocketEndpointTest.java) check frame order, packet sizes and the return to normal latency after a backlog.

The session gives the current answer a head start before it prepares the next empty decoder. [PocketMic](../../../apps/mobile/android/app/src/main/java/com/companionintelligence/avatar/PocketMic.java) waits for a quiet frame captured at least 500 ms after finalization, an empty input queue and no tentative or active turn. Optional preparation also yields while local generation or synthesis runs and for 300 ms after the last such call finishes. These conditions overlap. The [scheduling tests](../../../apps/mobile/android/app/src/test/java/com/companionintelligence/avatar/PocketReplyWorkTest.java) cover concurrent work, native failures and the grace period. New speech can start immediately. If it arrives before preparation, or preparation fails, the worker opens the decoder on demand and accounts for the delay in `decoderOnsetMs`. The capture thread keeps buffering during setup.

On Android, Vosk requests foreground thread priority from speech onset through finalization. The language and voice workers make the same request only during actual `begin`, `next` and `speech` calls. These are scheduling hints. [Priority tests](../../../apps/mobile/android/app/src/test/java/com/companionintelligence/avatar/PocketTurnPriorityTest.java) check that a higher priority stays intact, exceptions restore the original setting and permission denials do not break a turn. Standby preparation and the microphone input thread keep their original policies.

Only successful `end` events include these timing fields. All are elapsed integer milliseconds. No timestamps or raw microphone samples cross the bridge. The intervals overlap, so do not add the columns together.

| Field | What it measures |
| --- | --- |
| `endpointMs` | Trailing quiet samples counted by the detector, in 20 ms steps. |
| `queueMs`, `queuePeakMs` | Time from recorder read completion to worker processing for the last frame and the longest wait since onset. |
| `decoderStartMs` | Time spent opening this decoder on the session worker. A decoder claimed from initial standby reports zero. |
| `decoderOnsetMs` | Time spent synchronously opening a missing decoder inside the onset callback. Check queue delays too if frames arrived during preparation. |
| `decoderMs` | Accumulated time in Vosk feed calls across the turn, including any final partial packet. |
| `decoderCpuMs` | CPU time consumed on the decoder thread inside the same feed calls. Omitted if the Android thread clock is unavailable, denied or moves backwards. |
| `finalizeMs` | Partial packet flush and recognizer finalization. |
| `deliveryMs` | Posting the event from the decoder worker through dispatch on the Android UI thread. |
| `nativeTailMs` | Last frame classified as voiced, measured from its read completion to UI dispatch. This excludes subsequent WebView and JavaScript callbacks. |

Compare `decoderCpuMs` with `decoderMs` on the same turn. A large elapsed-time gap suggests that the thread waited or was descheduled. The CPU counter excludes work on other threads and cannot establish the cause of a delay by itself.

For a long tail, first compare quiet duration with the queue, finalization and UI delays. Compare native dispatch with the replay harness's independently measured time to the JavaScript callback. The detector's last voiced frame can differ from the known last sample of a test clip. Report only durations in shared diagnostics and keep transcripts and session identifiers private.

## First-turn performance

On Android, selecting Pocket allows the local model worker to initialize the two bundled Flite voices on the speech queue. Preparation does not play a sound. The WebView also compiles the common language checks in short batches. Every visitor message still goes through all the ordinary checks before generation, even if preparation has just started.

Android synthesizes responses on its native speech queue. A dedicated Web Worker decodes the synthesizer output, trims trailing silence, adjusts tempo without shifting pitch and transfers the resulting WAV to the existing Web Audio playback and lip-sync queue. The worker has no access to visitor audio. Its pending work is retired on page exit, a worker failure or a 10-second timeout. Older shells without Worker support keep their in-page output converter.

For non-immersive Android Pocket sessions, [the app](../../../apps/web/src/App.tsx) keeps the scene on demand rendering while the synthesizer and worker prepare the first reply buffer. [Playback state tests](../../core/src/services/tts/ttsService.dom.test.ts) distinguish pending synthesis from a scheduled buffer, including a canceled decode. Once the buffer is playing, animation returns to normal even if more words are arriving. Immersive sessions keep their own render cadence throughout.

For an emulator replay, substitute only the Android capture source in an isolated test build. Feed paced mono 16 kHz PCM in 20 ms frames. Confirm the test build has no microphone permission and no default network. Check that the WebView sees voice events without calling getUserMedia or sending PocketEars packets. Time these intervals separately.

- App process launch to an interactive scene
- Mic tap to capture ready, including any outstanding preparation
- Last voiced visitor sample to final transcript
- Final transcript to dispatch, first generated phrase and first non-silent scheduled answer

A scheduled Web Audio sample is a playback estimate. Check acoustic onset separately on hardware. Keep failed and incomplete trials in the report, separate recording overhead from timing runs and identify which caches were retained.

## Build

Use the private output directory from the Pocket build. Place these three original files in an input directory outside Git.

| Filename | Source |
| --- | --- |
| en.zip | [Vosk small US English 0.15](https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip) |
| vosk.aar | [Vosk Android 0.3.75](https://repo.maven.apache.org/maven2/com/alphacephei/vosk-android/0.3.75/vosk-android-0.3.75.aar) |
| COPYING | [Vosk Apache license](https://raw.githubusercontent.com/alphacep/vosk-api/master/COPYING) |

Run these commands from the repository root **after staging the chat and speech pack**. Set ANDROID_NDK_HOME to the installed r27 or newer toolchain. The staging script verifies pinned hashes for the model, runtime and license before use, checks 16 KiB load-segment alignment, and includes license notices.

```sh
bash packages/pocket-native/ears/stage-android.sh "$EAR_INPUTS" "$POCKET_NATIVE_DIR"
(cd apps/mobile/android && ./gradlew :app:assembleDebug)
```

The input is a 41 MB ZIP. [store_model.py](store_model.py) repacks the same 14 files in a deterministic, uncompressed 71 MB archive for faster first use. Android and Unity hosts should store the voskpack extension without further compression. Confirm the final APK contains assets/PocketEars/en.voskpack with ZIP method STORED. Leave at least another 90 MB free on the device for extraction.

[OfflineEar](../../../apps/mobile/android/app/src/main/java/computer/ci/avatar/OfflineEar.java) verifies the expected package digest before installing it outside backups. If en.voskpack is absent it can still read a pinned legacy en.zip. An invalid new archive fails closed. Existing verified model directories remain usable with either form. Only decoder search settings in the extracted configuration differ from upstream.

Verify byte equality, pin checking and migration of a prior staging directory from packages/pocket-native/ears.

```sh
VOSK_MODEL_ZIP="$EAR_INPUTS/en.zip" python3 -B -m unittest -v test_store_model.py
```

## Verify

- Select Pocket with the mic off. Check that no permission dialog or recording indicator appears. Tap once during preparation, then try again in a fresh session after waiting at least 30 seconds. Confirm both paths work.
- Start with networking disabled. Select Pocket, keep the microphone off and type a question. Then opt in to the mic and wait for the Android permission prompt. Verify the spoken question, transcript, reply, and a follow-up. Turn the mic off while speaking and confirm that the unfinished utterance cannot start a new turn.
- Deny permission, then grant it on a fresh tap. Switch apps while speaking and confirm that returning does not silently reopen the microphone. Try a short word, an interruption and a question with a pause.
- To exercise the live pipeline without a microphone, replace only `PocketCapture` in a private scratch build. Supply one 640-byte signed little-endian PCM frame every 20 ms and continue with silence after each clip. Keep that test source and recordings out of release builds. File replay omits the hardware microphone, acoustic echo and permission checks.
- List elapsed time from mic tap to readiness separately from the end of the last spoken word to the first audible answer. Include the silence tail, recognition, generation and speech playback in the second interval. Report first-use extraction, elapsed time since Pocket selection and any permission prompt separately. Label a turn that reuses a prepared decoder as warm. Retain failed and slow turns.

Run the Android endpoint tests and controller checks from the repository root.

```sh
(cd apps/mobile/android && ./gradlew :app:testDebugUnitTest --tests com.companionintelligence.avatar.PocketEndpointTest)
pnpm exec vitest run packages/core/src/services/stt/pocketMic.node.test.ts \
  packages/core/src/services/stt/pocketEars.node.test.ts \
  packages/core/src/services/useAgent.voiceTurns.dom.test.tsx
```

### Decoder-only file input

The separate `PocketEars` interface exercises the recognizer in isolation. It bypasses the Android recording thread and voice detector. Avoid running it during a live mic session.

For each decoder create one random session string. Await each call to `window.Capacitor.Plugins.PocketEars.exchange({ session, turn, op, data })`. Use a new positive turn number for each utterance.

1. Call **warm** once, then **begin**.
2. Send **feed** with `data` containing standard base64 for signed little-endian 16-bit mono PCM at 16 kHz, with no WAV header. Use 4,096-byte packets at 128 ms intervals for real-time input. The last packet can be shorter. The maximum duration is 60 seconds.
3. Read the text field from **finish**, or discard using **cancel**. Repeat from **begin** for a follow-up. Always call **close** at the end.
4. Submit the actual returned text to Pocket. Time from the end of the audio to the first substantive answer. Label these timings as decoder-only input.

Unity can embed the same assets and both shared libraries, plus [OfflineEar.java](../../../apps/mobile/android/app/src/main/java/computer/ci/avatar/OfflineEar.java). Preserve the Java class and its public and native methods under shrinking. Construct with an Android Context and serialize warm, start, feed, finish and close on an attached worker. Keep capture permission and session ownership in the host.
