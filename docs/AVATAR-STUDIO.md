# Companion Avatar Studio

Open **Gallery → Avatars → Avatar Studio** in the Marketplace web app, or append `?studio=1` to its base address. Finish the first-visit screen if it appears. Author in a browser window before entering XR. The app uses the same stage, animated bodies, speech service, model settings and conversation as the room.

## Make an interview coach

1. Choose **Library → Nora** and review her role, direction, example and voice. For a new character, use **Character → New guide**.
2. Enter a name and a short role. Pick a body or neural portrait. Maya, Harriet, Oscar and Arthur have a second outfit. Switch among the four light presets and use Face, Portrait and Full body to check the fit.
3. Under **Voice**, choose a preset and movement style. Give the guide one short direction such as “Ask about one project, then suggest one way to make the answer more specific.” The example helps someone browsing the library. The model receives the direction and role, without the example.
4. Under **Audition**, watch a wave and a walk. Use Look at me, Smile and Surprise to check facial motion. Turn, point to a machine, pick up a portable prop and return it to a surface. Check for a stable neckline, natural blinking and eye contact as the head turns. Use **Test mouth movement** to check the lips closing on M, B and P and rounding on “bowls”. Stop cancels the trial.
5. Choose **Save** for this browser, **Save a copy** for a variant or **Use guide** to return to the room. Using a guide activates it for the session. The back arrow discards unapplied edits. Choose a different avatar to end the custom role. Saved packs can be opened again from Library.

Connected chat uses the configured model and endpoint. Scripted experiences keep their authored answers. A preset selects the closest voice supported by the configured engine. Device voices, locales and availability vary. A speech sample can send its fixed line to the configured speech service. Studio never needs the microphone to edit a guide.

## Make an animal guide

Choose **Animals** in the appearance filter. Pick **Maine Coon**, **Labrador Retriever** or **Alpaca**, then set a name, role and voice. Use **Full body** in **Audition** to check foot contact during a walk. Tap **Wag tail** or **Eat** for the dog, **Perk up** or **Chew** for the alpaca, and **Act cute**, **Sleep** or **Wake up** for the cat.

Choose **Use guide** to bring the animal into the room. In a solo virtual room with space for the cat tree, tapping its toy invites the Maine Coon to play. The Labrador and alpaca use subtle head movements during speech. Only the cat has a jaw joint. See the [animal rig notes](../assets/README.md#animal-guides) and [rig tests](../packages/core/src/components/scene/avatar/animalRig.node.test.ts).

## Create yourself

**Gallery → Avatars → Avatar Studio → Create yourself** opens a local human capture workflow. Already have a rigged model? Skip to **Preview → Preview local GLB**. The [browser acceptance test](../apps/web/qa/turntable.mjs) exercises capture, ZIP export, local audition and use in the room. Use a loopback Studio server, a directory with synthetic `face.mp4` and `body.mp4`, and a matching 67-channel fitted GLB. Keep test results private.

```sh
PORT=5173 INPUT="$HOME/PrivateAvatar/inputs" OUTPUT="$HOME/PrivateAvatar/acceptance" \
  MODEL="$HOME/PrivateAvatar/first/export/avatar.glb" CAMERA=1 node apps/web/qa/turntable.mjs
```

`CAMERA=1` supplies a generated video stream and exercises recording, cancellation and track release without touching a real camera. Use `MOBILE=1` for a narrow viewport or `XR=1` for the browser Quest 3 simulation with controller input, VR and AR.

1. **Record.** With the adult subject’s permission, supply one face turn and one full-body turn. Film a steady 360° rotation over about 12 seconds. Begin facing forward, keep the camera stationary, and finish in the starting pose. Frame the head and collarbones for the first turn and include the shoes in the second. Each clip can be up to 96 MiB. Use MP4, MOV or WebM supported by the browser. The optional camera records silently. An existing video may contain sound and metadata.
2. **Style.** Set height in centimetres, then choose hair and outfit colours or let the worker estimate them. Save the private ZIP. Verify that it downloaded before changing tabs or leaving. The ZIP contains the original videos and a small job file. Keep recordings and outputs outside the public checkout.
3. **Fit on the workstation.** Follow the [offline setup and model options](../scripts/turntable/FITTING.md). The quick path estimates proportions and applies them to June’s existing body, clothes and hair. The optional GNM shape fit uses a local model. The experimental multiview path uses pinned Turntable Person scripts. Expect additional hand work for unfamiliar silhouettes, hair and clothing. Neither a perfect likeness nor a new wardrobe mesh is guaranteed.
4. **Review.** Compare face and body in `fit/comparison.jpg` across eight views. `fit/comparison.json` records centered silhouette overlap, which measures outline agreement only. Check all warnings in `fit/fit.json`. Try `export/avatar.glb` in **Preview**. The face should close on M, B and P, blink symmetrically and stay attached during a turn, wave and walk. Use **Use model** to bring it into the room for this session. Guide packs cannot embed a local model. Keep your GLB for next time.
5. **Choose a format.** Use the close or low GLB separately. Choose portable GLB for importers without Meshopt and WebP. Add `--fbx` and `--usdz` to request Blender conversions. See [export targets, limitations and credits](../scripts/turnexport/README.md). Test the actual engine importer before release.

With the worker installed, a local example is

```sh
python3 -B scripts/turntable/build.py "$HOME/Downloads/turntable-job.zip" "$HOME/guide-one" --fbx --usdz
```

Use a fresh private folder for each build. [Archive tests](../scripts/turntable/test_archive.py) and [preview tests](../apps/web/src/studio/turntable.node.test.ts) cover file boundaries. The [face rig tests](../packages/engine/src/face/rigs/rigs.node.test.ts) check partial speech support. The inspector follows the loader’s joint naming rules and distinguishes dedicated speech shapes from estimates. A mapped sound may still look similar to another sound.

### Correct the face marks

In **Style → Adjust face marks**, choose a frame with a level gaze and a relaxed mouth. Mark both pupils, both mouth corners and the bottom of the chin, using left and right as seen on screen. Drag to adjust or use the arrow keys. **Undo** backs up one change. Preview the leveled crop and choose **Apply marks**. **Cancel** preserves the previous mark set. **Use automatic fit** removes the override. Replacing the face video also clears it.

The ZIP includes the selected frame and marks. The worker levels the image, mask and points in the same coordinate system before measuring mouth width. A change in head roll should no longer make the measured mouth narrower. The fit can still change with yaw, talking or a wide smile. Check the comparison images before sharing any export.

## Fit a Character Foundry head

1. In **Character**, choose June or preview a fitted Female 07 body from **Create yourself**. Choose **Fit a 3D head**, also available under **Capture → Foundry**.
2. Choose **Mobile / XR** for reduced geometry or **Original** to inspect the full mesh on desktop. Confirm permission to use the files and the person's likeness.
3. Select a self-contained V4 head such as `guide.glb`. Include optional `guide_hair.glb`, `skin_gain.txt` and `skin_orm.png` in the **same selection**. The companion hair must use the V4 swing rig and 32-pair ribbon layout. Each file has a 96 MiB limit. Embedded PNGs are limited to 4096 pixels on each side. Links to other assets are rejected.
4. Wait for **Attached**. Switch between Neutral, Blink, Smile and Jaw. Choose **Live** for body-driven gaze and expression. **Test speech** uses your configured voice service for a fixed sample. The portrait files stay on the device. In **Speech shapes**, select an example to hold its pose. Tap it again, collapse the section or switch to Audition to resume live motion. The [mouth controller](../apps/web/src/studio/portrait/phonemes.ts) adds lip rounding, widening, lower-lip contact, closure and tongue movement to the native jaw. It maps the full 15-cue viseme set, including silence. Sounds with the same visible articulation share a pose. Timing depends on which speech cues your voice service supplies. [Rig tests](../apps/web/src/studio/portrait/rig.node.test.ts) check the manual and live paths.
5. Check **Hair**, **Motion** and **Breeze** during a wave and a turn. Moving shoulder, neck and skull volumes push the hair joints away from the body. These are approximations, and individual strands can still cross a collar. Reduced motion turns off secondary swing.
6. **Save 16-view study** creates a PNG of four expressions at 0°, 38°, 80° and 180° with a fixed camera. Select **Study the opposite side in raking light** to inspect 0°, −38°, −65° and −90° with a side light. The study resets the hair to its rest pose and leaves live animation running.
7. **Use portrait** keeps this head in the current session for walking, turning and speaking. **Remove head** restores the body’s face. Canceling Studio restores the previous selection. To save or export a reusable guide, remove the private head first. By default, reloading clears the portrait.

This is a local file adapter for the [Character Foundry V4 export](https://github.com/1337hero/character-foundry/tree/e2a72082c264c4f8fb58740a47e88ab30107c7ef). It reads calibrated skin gains, applies the roughness map in Original, preserves corneal highlights and retargets the five sibling joints. It requires an existing fitted head. Two-video fitting continues to produce a separate rigged body. No upstream code, character files or checkpoints are bundled.

### Prepare a smaller pack for XR

**Mobile / XR** can simplify the original pair at import time. To avoid sending the large meshes and textures to the headset, prepare a second copy once on your workstation. Use Node 26 with the workspace dependencies installed. Select a new output directory outside the checkout. Keep both directories private.

```sh
node apps/web/qa/prepare-portrait.mjs "$HOME/PrivateAvatar/guide.glb" "$HOME/PrivateAvatar/xr-ready"
```

The converter looks for matching hair and calibration files beside the source. It preserves joints and facial deltas while reducing geometry and sizing embedded textures to at most 1024 pixels per side. Select the resulting files together in **Mobile / XR**. The **Prepared for XR** label confirms that the decoder skipped runtime simplification. To see the original geometry again, reopen the source files. See the [conversion tests](../scripts/avatars/prepare-portrait.test.mjs) and [browser acceptance test](../apps/web/qa/foundry.mjs).

Direct Studio entry now starts with June when no guide has been selected, avoiding the initial load of a second character. [Selection tests](../packages/core/src/components/scene/avatar/avatarState.node.test.ts) cover existing choices and the standard room default. Measure time from page navigation and time from file selection separately. **Attached** follows a draw of the actual head, including its materials and motion rig.

### Open a saved portrait at startup

On a personal device, attach a prepared Mobile / XR head to June, wait for **Attached**, then select **Save on this device**. Bookmark **Open saved portrait** (`?studio=1&portrait=1`) in the same browser profile. The direct link reopens Foundry and loads the local files while the body and room start. A normal room or gallery link keeps the existing selection.

This optional shortcut keeps one copy of the prepared files (up to 24 MiB in total) in this origin’s IndexedDB. Anyone with access to the same browser profile can open it. The link contains no portrait data. Keep the source files elsewhere because browser storage can be cleared. **Remove head** detaches the preview. **Forget saved portrait** deletes the stored copy without deleting the original files. The active preview can remain visible until removed or closed.

Run the [browser acceptance test](../apps/web/qa/foundry.mjs) with `PIN_TEST=1` and a prepared `HEAD_GLB` to check opt-in, restore, existing guide preservation and deletion. [Storage tests](../apps/web/src/studio/portrait/device.node.test.ts) cover unavailable storage and invalid input. The `studio:portrait-drawn` performance mark is emitted on the animation frame after the head surface draws. Time from process launch separately when testing an XR shell. First-time permission and file selection, saved portrait launches, and the first run after headset boot are different measurements.

## Test a fitted voice

The [speech replay check](../apps/web/qa/studio-speech.mjs) takes an approved, fitted GLB and local audio in a private folder. Start the web Vite dev server on loopback. It needs the development modules to read the actual [face compositor trace](../packages/core/src/services/face/faceCompositorRegistry.ts). Use a fresh output directory outside the repository.

```sh
PORT=5173 INPUT="$HOME/PrivateAvatar/voice" OUTPUT="$HOME/PrivateAvatar/check-01" \
  MODEL="$HOME/PrivateAvatar/first/export/avatar.glb" node apps/web/qa/studio-speech.mjs
```

Provide a `dialogue.json` array. For each turn use `question`, `userWav`, `userTimings` for the visitor and `answer`, `replyWav`, `timings` for the response. The WAV paths are relative to the input directory. Use mono PCM16 at 8–48 kHz and up to 60 seconds. [Timing tracks](../packages/core/src/services/tts/timedStream.ts) use words, wtimes and wdurations, plus visemes, vtimes and vdurations for timed mouth shapes. Time fields are arrays of milliseconds. Select one side with `SPEAK=visitor` or `SPEAK=answer`, a zero-based subset with `TURNS=0,1`, another file with `MANIFEST=other.json` or a narrow viewport with `MOBILE=1`.

The runner plays fixtures through the app’s timed audio path, captures the scene and its Web Audio output, and checks the audio clock, speech activity, maximum combined shape weight and release. It also checks competing vowels during sampled P/B/M closures. See the [guide tests](../packages/core/src/services/face/guideSpeech.node.test.ts). Inspect the private WebM videos alongside the per-frame JSON. These checks cannot verify a model server, the accuracy of supplied timings or a physical device’s output latency. Keep the clips and traces private.

## What the checks mean

| Check | What it measures | Follow-up |
| --- | --- | --- |
| Animal rig | Mapped paws or feet and presence of a jaw joint | Verify the gait and ground contact in Full body view. |
| Human rig | The loaded body’s resolved upper-body joints and expression mappings | Missing head, neck or arm slots need a humanoid map or renamed bones. Inspect actual motion separately. |
| Inspect GLB or VRM | Header, joint bindings and named expressions read from the embedded glTF JSON | This is a preflight check. It does not install or execute the model, fetch external resources or guarantee a good pose. The file limit is 128 MiB and the JSON limit is 4 MiB. |
| Bundled Gaussian portrait | Actual point count and motion fields containing nonzero displacement | Check speech, blink and gaze in motion. A nonzero channel can still have poor alignment. |
| Voice | Playback and timing from the active speech adapter | A device may supply word boundaries only. See [voice timing](VOICE-PIPELINE.md) for stream formats and limitations. |

## Create a private Gaussian portrait

Open **Capture**, select Photo, Scan or LAM and confirm that you have permission. **Choose source & save job ZIP** writes an uncompressed archive locally using a browser worker. The archive contains the original file, including any metadata, and the job settings. Keep the ZIP private. Unpack into a new, private input folder. On a memory-constrained device, choose **Download worker settings** and put the source beside `job.json` manually.

Follow the [offline worker guide](STUDIO-WORKER.md) for source alignment, dependency setup and CPU or CUDA processing. Check `report.json`, then use **Preview a finished pair** to select the matching `.splat` and `.face` files together. A custom portrait is a session-only head. Using it does not create a portable full-body character. The four bundled heads have separate fitted bodies.

The photo path estimates a front surface. The scan path preserves supplied geometry within a point budget. Both estimate motion. LAM uses supplied motion. Lighting balance and neckline color are optional appearance corrections. None of these paths trains a new identity model.

## Share a guide

Export a version 1 pack from **Library**. The JSON includes the text you entered, preset IDs, asset references, SHA-256 fingerprints and use notes. It does not include chat, account state, inference settings, voice recordings or source media. Avoid private information in user-authored text. Import the file, inspect the settings and confirm them before activating or saving. A format check cannot tell whether a direction is appropriate.

The Marketplace collection is per installation. An operator can [review, approve or remove a pack](STUDIO-PUBLISHING.md). Publishing is an explicit offline action. There is no public write API. A mounted catalog is served at `/studio/catalog.json`. Changes appear when Studio reopens. Local saves are stored as `ci.studio.guides.v1`, up to 48 entries per browser origin. Export before clearing site storage.

## Development checks

From the checkout, use the repository's Node and pnpm versions. Verify the bundled models before building. Regenerate the reference index with `node scripts/studio/index-assets.mjs` only after reviewing intentional asset changes.

```sh
node scripts/studio/index-assets.mjs --check
pnpm exec vitest run apps/web/src/studio scripts/studio/publish.test.mjs
pnpm run check:stories Gallery
pnpm exec tsc -b apps/web
```

For a local production server set `PORT` to the loopback port and run `node apps/web/qa/studio.mjs`. Use `STATIC=1` only for a static preview lacking runtime config. Set `ARTIFACTS` to a private output directory to save screenshots. Optional fixtures are `RIG` for June's approved GLB, `PHOTO` for an authorized synthetic portrait and `PAIR` for a worker output basename without its extension. The test blocks nonlocal traffic and writes to the server, uses a fresh browser context and does not request microphone access.

For a local end-to-end portrait test, supply your own approved assets outside this checkout. Include the optional hair and calibration files alongside the head. The test blocks network access outside the local origin and rejects uploads.

```sh
PORT=5173 HEAD_GLB="$HOME/PrivateAvatar/guide.glb" node apps/web/qa/foundry.mjs
PORT=5173 HEAD_GLB="$HOME/PrivateAvatar/guide.glb" ORIGINAL=1 \
  MODEL="$HOME/PrivateAvatar/first/export/avatar-low.glb" node apps/web/qa/foundry.mjs
```

### Measure a saved portrait launch

Serve the production build on loopback. Use a prepared Mobile / XR pack with June. Run the first command to exercise saving, restoring and forgetting a portrait, then run the timing check.

```sh
PORT=5173 HEAD_GLB="$HOME/PrivateAvatar/guide.glb" PIN_TEST=1 node apps/web/qa/foundry.mjs
PORT=5173 HEAD_GLB="$HOME/PrivateAvatar/guide.glb" TRIALS=10 LIMIT_MS=2000 node apps/web/qa/portrait-startup.mjs
```

The timing check measures initial consent and import separately. Each subsequent trial launches a fresh Chromium process with the same temporary profile. The test disables HTTP caching and service workers, keeps the locally saved pack and waits for the frame after the portrait draws. Every saved launch must beat the limit. The test deletes the profile on exit. This checks a simulated Android XR viewport. Measure native activity startup, immersive session entry and first audible reply separately.

### Measure the Android XR app window

Use the [Android XR emulator benchmark](../apps/web/qa/android-xr/README.md) for the packaged WebView. It verifies the emulator identity, performs a separate first import and force-stops the test app before each timed launch. Both host and process time must be under the threshold. A missed or incomplete launch fails the run. The [benchmark tests](../apps/web/qa/android-xr/test_benchmark.py) exercise these checks. The QA APK includes a private portrait and must stay local.

Start with the first slow phase in the JSON report.

| Measurement | What it covers |
| --- | --- |
| `activityMs` | Creation of the Android process through activity startup |
| `loadingMs` minus `activityMs` | Initializing WebView before navigation |
| `studio:portrait-restore`, `files`, `decoded` | Storage read, loader initialization and the prepared head and hair |
| `body-decoded`, `animation-ready`, `gpu-ready` | The body, animation and GPU preparation on Android XR |
| `bound`, `rendered`, `drawn` | Attachment, the skin mesh drawing and the next animation frame |
| `processMs` minus `nativeDrawMs` | WebView visual-state callback and Android draw acknowledgement |

The phase names in the middle rows share the prefix `studio:portrait-`. Browser marks use the navigation clock. Loading the body and restoring a portrait can overlap, so adding their individual times would overstate the total. A visible portrait is one milestone. Test immersive session entry, first interaction, cold model loading and speech playback separately.

The [preload tests](../apps/web/src/lib/portraitPreload.node.test.ts) check which public assets the saved shortcut starts early. After changing the room lights, run `node packages/core/bake-machine-reflections.mjs --write` and then `node packages/core/bake-machine-reflections.mjs --check` to compare the Android XR reflection texture with the live lights.

## Design sources

[Soulgem](https://github.com/1337hero/soulgem/tree/f288cd98b284e24f1c197ee4b6541d539e18da47) informed the character and voice workflow and the decision to begin playback before complete timing analysis. [Splat Foundry](https://github.com/1337hero/splat-foundry/tree/c947334c317abca9369bd06c5dd375f3a3d25151) informed the separation of appearance correction, motion, fitting and offline compute. The implementation uses Companion's own runtime. No source, portraits or training weights from those projects are bundled.
