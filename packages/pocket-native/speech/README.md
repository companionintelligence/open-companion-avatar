# Local speech for Pocket

The optional static archive includes two US English Flite voices. Synthesis and playback are separate. The host supplies text, receives PCM and schedules it on its own audio engine. No voice installation or service connection is needed.

## Build

Obtain [the Flite 2.2 source archive](https://deb.debian.org/debian/pool/main/f/flite/flite_2.2.orig.tar.gz) and compare its SHA-256 against [the Debian source record](https://deb.debian.org/debian/pool/main/f/flite/flite_2.2-5.dsc). The build verifies the pinned archive before extraction, then uses Xcode or the Android NDK offline. Run from the repository root with a private output folder outside the checkout.

```sh
python3 packages/pocket-native/speech/build.py "$FLITE_TARBALL" "$SPEECH_OUT" iphonesimulator iphoneos xrsimulator xros macosx
```

Select just the SDK names needed. The output is arm64. Link only the matching `$SPEECH_OUT/<sdk>/libpocket_speech.a` and include `pocket_speech.h`. Include both `$SPEECH_OUT/FLITE-LICENSE` and `$SPEECH_OUT/FLITE-ACKNOWLEDGEMENTS` with each distribution. These are the upstream COPYING and ACKNOWLEDGEMENTS files. The build compiles the original sources with sockets disabled and a dummy audio driver. The separate wrapper selects SLT or RMS and removes excess leading silence. Keep the archive, extracted source, output libraries and test executables outside Git.

For Android arm64, set `ANDROID_NDK_HOME` to NDK r27 or newer. The `arm64-v8a` build targets API 26. It uses position-independent code and verifies that every loadable segment of the linked smoke executable has at least 16 KiB alignment.

```sh
python3 packages/pocket-native/speech/build.py "$FLITE_TARBALL" "$SPEECH_OUT" arm64-v8a
```

Link the static archive and `libm` into the final JNI shared object. Set `-Wl,-z,max-page-size=16384 -Wl,-z,common-page-size=16384` for the final link. Check the resulting shared object with `llvm-readelf -lW` before packaging. The archive by itself has no program headers.

## Use

Call `pocket_speak` from a background queue. Pass a NUL-terminated UTF-8 string up to 1024 bytes and voice 0 for SLT or 1 for RMS. A zero result returns mono signed 16-bit PCM. The count is the number of samples. Use the returned sample rate. Copy the samples before calling `pocket_speech_free` exactly once. A negative result means synthesis failed. Keep the caption visible and do not send the text to a remote service. On interruption, discard stale results before playback. The wrapper serializes Flite's shared registry and keeps each voice warm.

## Test

```sh
FLITE_TARBALL="$FLITE_TARBALL" python3 packages/pocket-native/speech/test_build.py
"$SPEECH_OUT/macosx/smoke"
xcrun simctl spawn "$IOS_UDID" "$SPEECH_OUT/iphonesimulator/smoke"
xcrun simctl spawn "$VISION_UDID" "$SPEECH_OUT/xrsimulator/smoke"
```

For Android, choose a private ARM64 emulator by its explicit serial. Copy only the smoke executable, run the probe, then remove the test files.

```sh
scratch=$(adb -s "$EMULATOR" shell mktemp -d /data/local/tmp/pocket-speech.XXXXXXXX | tr -d '\r')
adb -s "$EMULATOR" push "$SPEECH_OUT/arm64-v8a/smoke" "$scratch/smoke"
adb -s "$EMULATOR" shell chmod 700 "$scratch/smoke"
adb -s "$EMULATOR" shell "$scratch/smoke"
adb -s "$EMULATOR" shell rm -f "$scratch/smoke"
adb -s "$EMULATOR" shell rmdir "$scratch"
```

Use a booted simulator that matches each executable. Each smoke run rejects invalid parameters, generates four utterances alternating voices, checks the sample rate and non-silent onset, and frees the buffers. It measures text-to-PCM time within the process and the silent lead-in. App launch, language inference, audio-engine buffering and speaker latency require separate measurements.
