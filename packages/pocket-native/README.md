# Offline chat and speech for Pocket

[Using Pocket](../../docs/pocket-avatar.md) · [Offline voices](speech/README.md) · [Browser pack](../../scripts/pocket-assets/README.md)

Use this optional build to keep the guide, conversation state and synthesized answers on the device. The mobile shell renders the existing 3D avatar and feeds text to a bundled CPU model. The native room on visionOS has its own guide control. Keep the mic off for keyboard-only tests. Android can add [offline speech recognition](ears/README.md) separately. Camera inference and the talking portrait studio use separate integrations.

On mobile, selecting Pocket starts model preparation. The speech path prepares the fixed AI notice. An immersive Pocket session can play it on entry or after AR placement. If it does not finish, it is still due on the first turn. It can synthesize the reply while the notice plays. Replies use two bundled English Flite voices with a faster base tempo for long utterances. The model requires no Hub login. Switching to a network provider takes a separate user action. Switching away from Pocket drops the context. Stock source builds can omit the private pack.

## Prepare a private build

Use a disposable checkout with the usual workspace dependencies. Run from the repository root. Use absolute paths outside Git for the following inputs and outputs.

- Set and export LLAMA_CPP_DIR to [llama.cpp at 1579b025](https://github.com/ggml-org/llama.cpp/tree/1579b02545274244eb159d204218d8dfab37baf0). Install CMake 3.22 or newer, Ninja, Python 3.9 or newer and the relevant native SDK.
- In PACK, place [LFM2.5-VL-450M-Q4_K_M.gguf and its license](https://huggingface.co/LiquidAI/LFM2.5-VL-450M-GGUF/tree/1abed04b6fe71314d8c446a1371c03d7c332266d) as model.gguf and LIQUID-LICENSE. Copy the pinned llama.cpp LICENSE as LLAMA-LICENSE. Staging verifies the hashes of these three files. The 229,313,568-byte GGUF is the language component only.
- Set FLITE_TARBALL to the [pinned Flite source](speech/README.md). Use empty directories for SPEECH and OUT. Supply only the SDK names needed. Android needs ANDROID_NDK_HOME set to NDK r27 or newer. Apple builds use arm64 and Xcode.
- Keep generated apps, model weights and derived Xcode projects private. Review the [Liquid license](https://www.liquid.ai/lfm-license), including the legal entity definition and annual revenue threshold, before packaging for distribution. Retain the model, runtime and voice notices. Check application and avatar rights separately.

```sh
python3 packages/pocket-native/speech/build.py "$FLITE_TARBALL" "$SPEECH" arm64-v8a iphonesimulator iphoneos xrsimulator xros macosx
# Use the mobile shell without a second browser model.
unset POCKET_PACK
(cd apps/web && VITE_MOBILE_STORE_BUILD=true pnpm exec vite build)
(cd apps/mobile && pnpm exec cap sync)
```

### Android phones and tablets

```sh
bash packages/pocket-native/build-android.sh "$OUT/android"
# Optional fast path for ARM CPUs with dot product instructions.
POCKET_DOTPROD=ON bash packages/pocket-native/build-android.sh "$OUT/dot"
export POCKET_NATIVE_DIR="$OUT/pack"
bash packages/pocket-native/stage-android.sh "$PACK" "$OUT/android" "$POCKET_NATIVE_DIR" "$SPEECH" "$OUT/dot"
# Optional voice input. See ears/README.md for the three pinned EAR_INPUTS files.
bash packages/pocket-native/ears/stage-android.sh "$EAR_INPUTS" "$POCKET_NATIVE_DIR"
(cd apps/mobile/android && POCKET_PRIVATE_QA=1 ./gradlew :app:assembleDebug)
```

The QA flag adds a separate .pocketqa debug application ID for Android ARM64, API 26 and up. Omit the dot product build and last staging argument for a portable-only APK. Otherwise JNI selects the optimized library once, only when the CPU advertises support and the complete API loads. Keep both libraries from the same revision.

The shell opens the signed, uncompressed model at its Android asset offset. Aligned offsets allow memory mapping. Other offsets use buffered reads. Only the fallback for compressed or inaccessible assets needs a second 229 MB on disk. With [offline dictation](ears/README.md), selecting Pocket can prepare one empty Android recognizer for up to 30 seconds. Recording requires a separate tap. Android workers capture, detect and transcribe speech locally. The WebView receives turn events and final text. The shell prepares the system prompt when Pocket is selected and reuses matching tokens across turns. Flite runs on a separate queue.

Verify the debug signature and 16 KiB alignment. Check install, first question, follow-up, background/resume and offline audio on the target. Plan asset delivery and size validation before a Play build. Headsets running a Unity player require the separate Unity integration.

### iPhone, iPad and Vision Pro

```sh
bash packages/pocket-native/build-apple.sh iphonesimulator "$OUT"
python3 packages/pocket-native/stage-apple.py apps/mobile/ios/App/App.xcodeproj "$PACK" "$OUT/libpocket-iphonesimulator.a" "$SPEECH"
# For a booted simulator, the standalone probe checks the model and PCM without UI.
bash packages/pocket-native/apple/check-simulator.sh iphonesimulator "$UDID" "$PACK/model.gguf" "$OUT" "$SPEECH"
```

Build the generated App-Pocket.xcodeproj in Xcode. For device testing use iphoneos for both the build and archive name. Use a fresh directory for each staging run. For the [native visionOS room](../../apps/vision-pro/ROOM.md), install the room sources in the generated web-spatial.xcodeproj first. Pass that project and the matching xrsimulator or xros archive to the same staging script. Use the room's Pocket control. Test the complete app separately from the probe.

### Desktop and engine integrations

```sh
bash packages/pocket-native/build-macos.sh "$OUT"
# Linux host
cmake -S packages/pocket-native -B "$OUT/linux" -DLLAMA_CPP_DIR="$LLAMA_CPP_DIR" -DCMAKE_BUILD_TYPE=Release
cmake --build "$OUT/linux" --target pocket_native
```

The [local portrait bridge](../../scripts/pocket-bridge/README.md) can use libpocket_mac.dylib. Linux builds produce libpocket_native.so. The C API in pocket_native.h is also the boundary used by the Unity and Unreal integrations. Package the correct platform libraries, notices and model with each player.

## Runtime checks

On a Mac, after building the library, run the following check with the verified GGUF. It tests aligned and unaligned archive entries, invalid offsets, changing instructions, follow-ups, cancellation and reset.

```sh
python3 packages/pocket-native/check-runtime.py "$OUT/libpocket_mac.dylib" "$PACK/model.gguf"
```

The standalone android-probe.cpp tests a disposable model copy in a new native process. Its cold option checks model page residency. It cannot measure Android activity startup, rendering, dictation or speaker playback.

## Timing a reply

Test fresh process launches and disk-cold model loads separately. Measure launch to interactive, submit to the first substantive answer, and end of microphone input to audible reply as separate intervals. Keep the notice in the elapsed time and exclude it as an answer. Check the transcript, interrupt a turn, reset, and confirm a newly selected avatar starts with an empty history. Retain failures and long waits in the test report.
