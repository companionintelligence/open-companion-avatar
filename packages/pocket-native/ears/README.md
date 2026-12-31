# Offline English dictation in Android Pocket

This optional pack adds an ARM64 decoder to the Android [Pocket build](../README.md). The app keeps its existing voice activity detector. On a microphone tap, the shell prepares the bundled [Vosk](https://alphacephei.com/vosk/) model in app-private storage and processes 16 kHz audio in memory. A missing decoder stops dictation and leaves typing available. A change between local and network speech disarms the microphone. The Android permission prompt still applies.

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

- Start with networking disabled. Select Pocket, keep the microphone off and type a question. Then opt in to the mic and wait for the Android permission prompt. Verify the spoken question, transcript, reply, and a follow-up. Turn the mic off while speaking and confirm that the unfinished utterance cannot start a new turn.
- For emulation without capture, open the developer console of the local QA shell and use the plugin contract below. Replay synthetic test voices from local files. Keep earlier misrecognitions in your benchmark. Do not publish private recordings.
- Check the real VAD controller and speech routing with the tests below. The VAD tests cover a 320 ms clear tail after sustained speech and retain the normal pause window for hesitant speech.

```sh
pnpm exec vitest run packages/core/src/services/stt/pocketEars.node.test.ts \
  packages/core/src/services/vad/adaptiveEndpoint.node.test.ts \
  packages/core/src/services/useAgent.voiceTurns.dom.test.tsx
```

### File input

For each decoder create one random session string. Await each call to `window.Capacitor.Plugins.PocketEars.exchange({ session, turn, op, data })`. Use a new positive turn number for each utterance.

1. Call **warm** once, then **begin**.
2. Send **feed** with `data` containing standard base64 for signed little-endian 16-bit mono PCM at 16 kHz, with no WAV header. Use 4,096-byte packets at 128 ms intervals for real-time input. The last packet can be shorter. The maximum duration is 60 seconds.
3. Read the text field from **finish**, or discard using **cancel**. Repeat from **begin** for a follow-up. Always call **close** at the end.
4. Submit the actual returned text to Pocket. Time from the end of the audio to the first substantive answer. File injection at this boundary bypasses microphone capture and VAD. Measure those separately.

Unity can embed the same assets and both shared libraries, plus [OfflineEar.java](../../../apps/mobile/android/app/src/main/java/computer/ci/avatar/OfflineEar.java). Preserve the Java class and its public and native methods under shrinking. Construct with an Android Context and serialize warm, start, feed, finish and close on an attached worker. Keep capture permission and session ownership in the host.
