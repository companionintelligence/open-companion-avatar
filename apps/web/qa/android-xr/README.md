# Android XR window startup benchmark

Use this private check to time a stopped QA process opening June with a saved, prepared portrait. The test window runs the production web bundle in an Android WebView. It uses the same asset files as the web build, packaged locally for the tested scene. Results cover this window and its software draw acknowledgement. Test immersive OpenXR entry, booting the headset, optical presentation and speech latency separately.

## Run locally

1. Use macOS or Linux, Python 3.9+, JDK 17 or later, Android SDK platform 34, platform-tools and build-tools 36.0.0. Set `ANDROID_HOME` and `JAVA_HOME`. Use `--build-tools` to select a different installed version.
2. Start a **disposable Android XR AVD** without snapshots. Use `adb devices` and `adb -s emulator-5554 emu avd name` to identify it. The runner requires both the exact serial and the exact AVD name. It checks the emulator console, QEMU flag, Android XR model and boot status before installing or starting the app.
3. Choose a prepared Mobile / XR head that you have permission to test locally. The optional `--hair`, `--gain` and `--orm` arguments include a matching hair GLB, calibration text and skin PNG. The total limit is 24 MiB. Only the named files are included. Use a dedicated **QA-only** keystore with the same password for key and store. Keep keys, fixtures and the report outside this repository.
4. Run these commands from the checkout root. Replace the example paths, alias and device identifiers with your own. Omit optional files when absent.

```sh
pnpm --filter @ci-avatar/web build
python3 -B apps/web/qa/android-xr/benchmark.py \
  --serial emulator-5554 --avd XR_Glasses \
  --dist apps/web/dist \
  --head "$HOME/PrivateAvatar/guide.glb" \
  --hair "$HOME/PrivateAvatar/guide_hair.glb" \
  --gain "$HOME/PrivateAvatar/skin_gain.txt" \
  --orm "$HOME/PrivateAvatar/skin_orm.png" \
  --keystore "$HOME/PrivateAvatar/qa.p12" --alias local-qa \
  --report "$HOME/PrivateAvatar/startup.json" \
  --trials 10 --limit-ms 2000 --confirm-private-qa
```

The confirmation flag authorizes packaging those files into a temporary signed APK, installing it on the specified emulator, automatically accepting the fixture permission prompt and saving the portrait there. The password is entered at a hidden terminal prompt and passed to the Android signer on standard input. The app requests no Android permissions. The runner refuses an existing QA package. It removes its installation after the tests if the target and install location still match. If the emulator disconnects or cleanup fails, discard the temporary AVD and its data. Never publish the APK or upload the fixture.

## Test saving before an immediate restart

Add `--fresh-installs` to the command above to repeat the entire test for each trial. On a disposable emulator the harness installs a clean QA app, imports and saves the synthetic portrait, then immediately force-stops the app. It reopens the saved portrait link in a new process and removes the QA app before the next trial. The first restart counts. There is no pause for WebView to flush local storage.

Read `setupPassed` and `passed` separately. The first counts clean launches through the save confirmation. The second counts restored portraits with the Android XR flag, the read and draw marks in order, a distinct process and both elapsed times below the limit. Both counts must match `planned` for `ok`. Guest boot and package installation precede both measurements. See `test_fresh_installs_force_stop_after_each_save` and `test_quick_default_draw_or_slow_fresh_setup_cannot_pass`.

## Isolate a run

Give the test its own AVD data directory. For a machine with an installed Android XR image and the XR Glasses profile, create a new profile and launch it in the foreground. Choose a free emulator port. Use the same `ANDROID_AVD_HOME` for profile creation and launch.

```sh
export ANDROID_AVD_HOME="$(mktemp -d)"
emulator -accel-check
avdmanager create avd --name AvatarXRBench --device xr_glasses_device \
  --package 'system-images;android-34;android-xr-preview-playstore;arm64-v8a'
emulator -avd AvatarXRBench -port 5576 -accel on -gpu host -no-snapshot \
  -no-window -no-audio -camera-back none -camera-front none
```

The example image runs on Apple silicon. Match the ABI to the host. Wait for `adb -s emulator-5576 shell getprop sys.boot_completed` to print `1`. Confirm the renderer with `adb -s emulator-5576 shell dumpsys SurfaceFlinger | grep '^GLES:'` and use `--serial emulator-5576 --avd AvatarXRBench` in the command above. Record host CPU availability during the run. A separate profile isolates app data but shares CPU and GPU time with other work. Keep the initial import, every timed launch and any system warnings in the results. After the runner finishes, verify the AVD name again before stopping that emulator and discarding the disposable profile.

## Read the result

The runner reports setup separately as `setupMs`. Each measured launch keeps that saved profile, force-stops the app and verifies that its process is gone. A new trial ID isolates log events. The portrait renderer emits `studio:portrait-drawn` on the animation frame following the fitted surface draw. The shell then waits for the WebView visual-state callback and the next Android draw before acknowledging readiness.

- **hostMs** spans the ADB start request through the ready event arriving on the host.
- **processMs** measures Android process creation through the draw acknowledgement using guest uptime.
- **webDrawMs** measures navigation through the web renderer's draw mark. Optional `timeline` entries include phase marks and selected local resources. A resource row reports file name, request start, response end and decoded bytes, with times in milliseconds.

The clocks can diverge in an emulator. Compare each elapsed interval separately. Every planned attempt must complete with a new process and both full timings strictly below the limit. Timeouts, incomplete attempts and failed launches count against the requested total. A failed check exits nonzero. Review a screenshot alongside the report to catch system dialogs and rendering defects.

## Test the harness without Android

```sh
(cd apps/web/qa/android-xr && python3 -B -m unittest -v test_benchmark.py)
```

[The tests](test_benchmark.py) cover target validation, explicit fixture selection, package ownership, setup failure, cleanup, draw evidence and the strict threshold. They run with temporary files and simulated command responses.
