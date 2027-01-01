# Companion Avatar mobile apps

Capacitor 8 shells around the web app that `apps/web` builds: an Android project in `android/` and an
iOS project in `ios/`. `cap sync` copies the web build (`../web/dist`) into each project, so the apps
run from their own origin and never load the website; `capacitor.config.ts` has no `server.url`, and
`tests/native-config.test.mjs` fails if one is added.

The Apple bundle ID and Android application ID are `com.companionintelligence.avatar`. Review the [native release tests](tests/release-candidate.test.mjs) before changing either project.

## Android

### Build

```bash
pnpm install --frozen-lockfile                   # from the repo root
VITE_XR_PACKAGE=mobile pnpm --filter @ci-avatar/mobile build:web:store
node apps/desktop/scripts/store-payload.mjs --assets
pnpm --filter @ci-avatar/mobile exec cap sync android
pnpm --filter @ci-avatar/mobile run notices      # THIRD-PARTY-NOTICES.txt and LICENSE.txt into the APK
cd apps/mobile/android
./gradlew assembleRelease                        # app/build/outputs/apk/release/
```

`run notices` writes `android/app/src/main/assets/licenses/` (ignored by git) with
`scripts/third-party-notices.mjs`: the web app's npm packages, every bundled avatar, animation and prop,
Capacitor's runtime and the Maven libraries Gradle resolves for the release build. It runs Gradle, so
sync first.

The release build is not debuggable and does not allow Android backup (`allowBackup="false"`: the
WebView's storage holds the user's settings and chosen server). On Android 12 and later a
device-to-device transfer can still copy the app's data; `dataExtractionRules` would stop that too.

### Signing

`app/build.gradle` signs the release build only when all four of these are set, from the environment
or from `android/keystore.properties` (ignored by git; see `keystore.properties.example`):

| Environment | keystore.properties | |
| --- | --- | --- |
| `KEYSTORE_PATH` | `storeFile` | the keystore file |
| `KEYSTORE_PASSWORD` | `storePassword` | its password |
| `KEY_ALIAS` | `keyAlias` | the key's alias |
| `KEY_PASSWORD` | `keyPassword` | the key's password |

With some but not all of them set, Gradle warns and the build stays unsigned. Keystores never go in the
repository.

### Versions

The [release candidate](../../release/candidate.json) selects Android 1.3.0 (504006) and Apple 1.3 (504006). Run `node apps/mobile/scripts/check-release.mjs` from the repository root. The [native release tests](tests/release-candidate.test.mjs) check for stale metadata across platforms. Both iOS configurations target iPhone and iPad. Confirm a fresh build number in each store before uploading. Update the candidate, Android and Xcode build numbers together.

Version 1.2, build 504004, has been in the App Store for iPhone and iPad since December 21, 2026. Apple received [iOS 1.3](STORE-PREP-IOS.md#13-review) for review on December 25, 2026. Its iOS build override was 504007. Both 504006 and 504007 have been used on iOS. Choose an unused build number before another upload. Run `VITE_XR_PACKAGE=mobile pnpm --filter @ci-avatar/mobile build:web:store` before syncing the web client into either mobile project. From the root, check the resulting files with `node apps/desktop/scripts/store-payload.mjs --assets`. The [manual workflow](../../.github/workflows/mobile-release.yml) defaults to a throwaway Android key and an unsigned iOS archive with both uploads disabled.

### Optional diagnostics

For the [mobile workflow](../../.github/workflows/mobile-release.yml), `XR_SENTRY_DSN` contains the public Avatar project address. For the local build above, supply it as `VITE_XR_SENTRY_DSN` in the build and verification environment. Leave it unset for an unconfigured build. Keep the old browser SDK variable unset. Verify the actual files after Capacitor sync, before signing.

**Settings → Share error codes** starts off. With a valid destination, a labeled mobile package can opt in without a server. A configured `VITE_API_BASE` adds an operator check before delivery. Read the [data fields and controls](../../docs/operations/error-reporting.md) and [public privacy notice](https://ci.computer/privacy/companion-avatar). The [native reporting tests](tests/reporting.test.mjs) check the expected destination and iOS privacy manifest. The [intercepted browser test](../../scripts/check-xr-consent.mjs) verifies the mobile web bundle. Repeat the switch, relaunch and cancellation checks on both signed shells.

### Releases

Use [mobile-release.yml](../../.github/workflows/mobile-release.yml) for the June APK and AAB. It builds the mobile payload. Confirm the installed APK uses the `mobile` channel and the intended signing key before offering an update. For the separate [GitHub prerelease workflow](../../.github/workflows/native-release.yml), select `android_signing=skip` when preparing desktop installers. Do not distribute a mobile app carrying desktop web settings.

The GitHub workflow supports these signing choices.

- `keystore`: the release key, from the repository secrets `AVATAR_KEYSTORE_BASE64` (the keystore,
  base64), `AVATAR_KEYSTORE_PASSWORD`, `AVATAR_KEY_ALIAS` and `AVATAR_KEY_PASSWORD`. The job decodes the
  keystore into the runner's temp folder and passes the four values to Gradle as the variables above.
- `throwaway` (default) makes a temporary key for a dry run.
- `auto` (optional): `keystore` when all four secrets are set, else `throwaway`.
- `skip`: no APK.

The file name says which key signed it: `avatar-companion-<tag>-android-keystore-signed.apk` or
`…-throwaway-signed.apk`. Android installs an update only over an app signed with the same key, so a
build signed with a different key needs the installed app uninstalled first, and that deletes its data.
The release notes give the signing certificate's SHA-256.

People install the APK by sideloading: open it on the phone and allow the browser or file manager to
install unknown apps. Android 7.0 (API 24) or later.

### Servers

The page's origin is `https://localhost`. The app starts in demo mode (the avatar and scripted text
chat). For a language model, open Settings, pick **Proxy** with your BFF's `https://` chat URL or
**Ollama** with an `https://` address, and press **Check connection**. The WebView reaches HTTPS
servers only: cleartext traffic is off and the page is HTTPS. The BFF in `apps/proxy` allows
`https://localhost` by default, and so does Ollama.

Store preparation (Play listing, data safety, upload key and Play App Signing) is in
`STORE-PREP-ANDROID.md`. Nothing here uploads to Google Play.

## iOS

The iOS project builds in Xcode on a Mac. `pnpm --filter @ci-avatar/mobile sync:ios` copies the web
build into it with `THIRD-PARTY-NOTICES.txt` and `LICENSE.txt`. The commands for the simulator and for a
paired iPhone are in the root README ([iOS](../../README.md#ios)). `scripts/ios-archive.sh` makes an App
Store archive on your Mac; `.github/workflows/mobile-release.yml` makes one with
`scripts/ios-store-build.sh`. Both refuse a web bundle without the notices
([docs/RELEASE-PIPELINES.md](../../docs/RELEASE-PIPELINES.md)). Signing, App Store Connect and review are
in `STORE-PREP-IOS.md`; where each build ships is in [docs/PUBLISHING.md](../../docs/PUBLISHING.md).

The iOS app, like the Android one, asks before it sends anything typed or said to a server. Apple's speech
recognition is asked about by iOS itself, with its own alert, so the app shows no sheet of its own for it.
Review **Report** on generated replies separately from optional diagnostics.

**Settings → About** links the privacy policy and support pages, which open in the system browser. In the
iOS app, **Licences and notices** also shows `THIRD-PARTY-NOTICES.txt`, `LICENSE.txt` and the voice
detector's licences, from the app's own files; `sync:ios` writes the first two.

The iOS app's origin is `capacitor://localhost`, which the BFF does not allow by default: add it to
`APP_ALLOWED_ORIGINS`. Without it **Check connection** fails to reach the server
([docs/DEVICE-QA.md](../../docs/DEVICE-QA.md)). Reaching a server from the simulator or a phone also needs HTTPS: see
[Test with a backend](../../README.md#test-with-a-backend).

## Tests

```bash
pnpm --filter @ci-avatar/mobile test:native
```

### Android offline response gate

Use the [replay checker](scripts/check-android-replay.mjs) on private Android Pocket QA results. The capture harness, synthetic voice clips and instrumented APK are separate QA assets. This checkout includes the validator and [synthetic regression tests](tests/android-replay.test.mjs). Running the validator requires only Node and the recorded JSON files.

From the repository root, specify the planned trial count and supply one file per attempt, in order.

```sh
node apps/mobile/scripts/check-android-replay.mjs --trials 2 --turns 2 \
  "$QA/run-01/stream.json" "$QA/run-02/stream.json"
node --test apps/mobile/tests/android-replay.test.mjs
```

The default is two turns per trial. Use a separate invocation for each intended turn count. Keep interrupted attempts in the batch, including paths for missing reports. The checker fails on absent, incomplete or duplicate evidence, clock inconsistencies, recorded page errors, external requests, browser microphone attempts and legacy audio bridge calls. It checks the recorded events only. Verify disabled networking independently on the emulator. The raw files may contain transcripts or private settings. Keep them outside Git and share only the checker’s numbered results.

Every turn must be **strictly under 2,000 ms** from the last voiced input sample to the first scheduled non-silent sample of the matching answer. This interval includes recognition, generation, synthesis and playback scheduling. The initial disclosure, app launch and microphone preparation happen separately. Scheduled Web Audio playback estimates onset. To establish acoustic latency on a headset, measure its speaker output. Record whether each run used a fresh installation, a fresh process or warmed models. See [Android recognition timing](../../packages/pocket-native/ears/README.md#recognition-timing) for the individual counters.

#### Comparing recognizer search settings

Set `POCKET_QA_FAST_SEARCH=1` only for an opt-in `POCKET_PRIVATE_QA=1` debug
build with the native pack. This selects the 40/400 candidate bounds and
6.5/1.0 beams on both Android voice entry points. Production keeps the
80/1100 bounds and 8.0/1.5 beams. The test profile extracts its own copy
of the verified speech pack and cannot claim the ordinary Unity preload.
Check transcript accuracy on varied speakers and questions alongside
time to the first voiced sample. A smaller beam can lose words.

Use the [paired speech checker](scripts/check-android-asr.mjs) after a private
decoder run. The [synthetic regression tests](tests/android-asr.test.mjs)
cover pairing, word edits and non-speech controls. Keep the recordings and
all input files outside the repository.

```sh
node apps/mobile/scripts/check-android-asr.mjs "$QA/manifest.json" "$QA"/raw-*.jsonl
node --test apps/mobile/tests/android-asr.test.mjs
```

Supply a JSON array of clips with a unique nonnegative integer `id`,
lowercase PCM `sha256`, positive even byte `length` and `expected` text.
Use `group` equal to `nonSpeech` with empty text for silence and noise controls.
Each JSONL result records the same `id` and `sha256`, byte count as `bytes`,
positive decoder `cpuMs`, `profile` equal to `existing` or `fast`, and
`result.text`. Verify the input hashes on the guest before running either
profile. The checker compares the reported identities only.

The checker lowercases and splits on whitespace. Give the references the
same punctuation conventions as the decoder. It prints aggregate counts
and word error rates, with false transcripts on non-speech tracked separately.
Exit 1 flags a newly lost exact match, a new false transcript on any control
or more total word edits. Exit 2 indicates unusable evidence. Run the
response gate separately to check real-time playback.

#### Private Android timing trace

To separate native work from emulator scheduling, build the debug Pocket
variant with the verified native pack, `POCKET_PRIVATE_QA=1` and
`POCKET_QA_TURN_TRACE=1`. Release builds and ordinary debug builds leave this
off. The private harness can copy the following integer durations from
successful `begin`, `next` and `speech` replies. These fields contain only
elapsed microseconds. There is no extra log or network request.

| Field | Interval |
| --- | --- |
| `qaQueueUs` | Main-thread dispatch to the worker starting the request |
| `qaWorkUs` | Worker elapsed time including pauses and native work |
| `qaCpuUs` | CPU time on that worker only, when available |
| `qaReturnUs` | Worker completion to the activity resolving the request |

CPU time overlaps worker elapsed time. Do not add it to the other numbers.
The caller's round trip also includes the Capacitor bridge, JavaScript and
scheduling outside the measured interval. Only the original audio clock
determines whether a reply beats the deadline. Run the same prerecorded
questions with and without capture, reporting the observed load separately.

#### Optional CPU load on a disposable Android emulator

Build the [standalone load fixture](tests/android-voice-load.c) outside the APK. Set `ANDROID_NDK_HOME` to the NDK directory and `QA` to a private output directory. This example targets an ARM64 emulator at API 26 or later.

```sh
"$ANDROID_NDK_HOME"/toolchains/llvm/prebuilt/*/bin/aarch64-linux-android26-clang \
  -std=c11 -O2 -Wall -Wextra -Werror apps/mobile/tests/android-voice-load.c -o "$QA/voice-load"
```

1. Verify the serial and AVD name of a disposable, offline emulator. Copy the executable to its temporary directory. The fixture requires a QEMU guest property.
2. For each attempt, start `/data/local/tmp/voice-load /data/local/tmp/voice19.run-01` in the guest. Use a new, absent stop file each time. Its suffix accepts letters, digits and hyphens. Redirect the command's stdout to `stress.log` beside that attempt's `stream.json`.
3. Wait for the `ready` line before launching the app. When replay finishes or fails, create the stop file in the guest and wait for the helper to exit. Preserve both lines, including the final newline. The helper stops itself after about 130 seconds.

Choose the minimum **before** running a series. This example requires at least one CPU core on average per attempt.

```sh
node apps/mobile/scripts/check-android-replay.mjs --trials 2 --turns 2 --min-load-cores 1 \
  "$QA/run-01/stream.json" "$QA/run-02/stream.json"
```

Three workers each aim to occupy 32 ms of every 40 ms. The guest measures their combined CPU time divided by elapsed time. That average can vary with scheduling and cannot prove constant load during each turn. The [checker tests](tests/android-replay.test.mjs) cover missing, partial and reused logs, inconsistent clock and CPU measurements, and coverage from input start through scheduled answer onset. Omit `--min-load-cores` for ordinary replays.

#### Check a recording with its replay

Recording adds load. Measure it separately, and keep failed recordings in the results. For an Android XR emulator, compare the guest's `screenrecord` at a smaller resolution with the emulator console's display recorder at 24 fps. The latter avoids running an encoder on the guest. Capture only the emulator display. Keep the guest offline and use synthetic fixture audio.

Add `--recorded guest` or `--recorded host` after the optional load flag. This example requires two recorded attempts with at least one measured core of load.

```sh
node apps/mobile/scripts/check-android-replay.mjs --trials 2 --min-load-cores 1 \
  --recorded guest "$QA/rec-01/stream.json" "$QA/rec-02/stream.json"
```

The private harness writes the following fields to `alignment.json` alongside each replay.

| Fields | Meaning |
| --- | --- |
| `recorder`, `movie`, `sha256` | `guest` or `host`, sibling reference MP4 filename (letters, digits, underscores and hyphens, up to 64 MiB), and digest of the mix before overlays |
| `firstMs`, `sourceFrames`, `sourceDuration`, `longestFrameGap` | Guest epoch of the first source frame in ms, frame count, and source duration and longest presentation interval in seconds |
| `start`, `end`, `events` | Mix bounds in source seconds and ordered clip objects with `start` and `end` in mix seconds. Include one disclosure, then one visitor and one continuous reply per turn |
| `audioCorrelation` | Correlation of the decoded mixed audio with the timed PCM, above 0.98 |
| `maxTimestampError` | Guest capture only. Maximum absolute difference in seconds between frame timestamps and the Android timestamp track, below 0.045 |
| `startCallHalfWidthMs`, `stopDeltaMs` | Host capture only. Half the interval between guest clocks bracketing the recorder start, below 175 ms, and the difference between stop and final frame, under 600 ms in either direction |

The checker rejects gaps over half a second, clipped or unmatched cues, ambiguous multi-clip replies and changed reference files. It uses the harness's timestamp measurements. Inspect the video separately for frozen or incorrect content. Host capture alignment is approximate. Neither clock tolerance changes the two-second voice budget.

### Play signing and distribution

The private US English draft reserves `com.companionintelligence.avatar` for the phone and Android XR routes. Coordinate distinct version codes and signing across phone and Aura uploads. Verify the upload certificate against Play Console after enrollment. The public app-signing certificate can differ from the upload certificate. Keep the upload key, Keychain password, backups and all unpublished binaries out of Git. Use a separate upgrade plan for direct APKs.

Run [the archive comparison](scripts/check_payload.py) against the specific mobile build used for sync before leaving the build environment. See [the pipeline instructions](../../docs/TESTING-PIPELINE.md#mobile-package-integrity).
