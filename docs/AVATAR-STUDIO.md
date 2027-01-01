# Companion Avatar Studio

Open **Gallery → Avatars → Avatar Studio** in the Marketplace web app, or append `?studio=1` to its base address. Finish the first-visit screen if it appears. Author in a browser window before entering XR. The app uses the same stage, animated bodies, speech service, model settings and conversation as the room.

## Build a guide with an editable avatar

1. In **Character**, choose **Create avatar** to open Workshop. Pick a human, stylized character or creature. A detailed human can also use **Fit face from photos or video → Fit body proportions**. Review the fit, choose **Apply design** and adjust the hair or clothes. [Photo, body and export scenario](../tests/scenarios/face-fit.spec.ts) · [Workshop scenarios](../tests/scenarios/workshop.spec.ts)
2. Choose **Save to Studio** to keep the editable design in this browser. Set the guide's role and voice. In **Audition**, use **Fine detail** to inspect hair and fabric at higher resolution on standard displays. This can slow playback. Choose **Save** to link the guide to the design. Reopen it through **Library** and choose **Edit design**. The link follows edits. [Reload and audition scenario](../tests/scenarios/studio-workshop.spec.ts)
3. **My designs** lists the local characters. **Save changes** updates the shared design. Use a copy for independent changes. A guide with a personal design cannot be exported as a public guide pack. Export the avatar separately under **Edit design**. Treat fitted recipes and GLBs as private. [Guide format tests](../apps/web/src/studio/linkedGuide.node.test.ts) · [Library tests](../packages/core/src/components/studio/library.dom.test.ts)
4. For an existing detailed Workshop human GLB, use **Create yourself → Preview**. In **Character**, choose **Edit a copy** to reopen its embedded recipe. This recreates the design and leaves the imported animation in the original file. Previewing alone does not add a design to your library. [Browser check with WORKSHOP=1](../apps/web/qa/foundry.mjs)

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
2. **Style.** Set height in centimetres, then choose hair and outfit colours or let the worker estimate them. Save the private ZIP. Verify that it downloaded before changing tabs or leaving. On iOS, save to **Files**. On Android and macOS, use a browser for [recording and export](../apps/web/src/lib/saveFile.dom.test.tsx). The ZIP contains the original videos and a small job file. Keep recordings and outputs outside the public checkout.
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

1. In **Character**, choose a standing detailed Workshop human or June. You can also preview a fitted Female 07 or compatible Workshop body through **Create yourself**. Choose **Fit a 3D head**, also available under **Capture → Foundry**. [Workshop attachment tests](../apps/web/src/studio/portrait/workshop.node.test.ts) · [Browser check](../apps/web/qa/foundry.mjs)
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
| `studio:portrait-read`, `restore`, `files` | Starting the local storage read, starting the loader and having both the files and parser available |
| `decoded` | Prepared head, hair and skin calibration ready |
| `body-decoded`, `animation-ready`, `gpu-ready` | The body, animation and GPU preparation on Android XR |
| `bound`, `rendered`, `drawn` | Attachment, the skin mesh drawing and the next animation frame |
| `processMs` minus `nativeDrawMs` | WebView visual-state callback and Android draw acknowledgement |

The phase names in the middle rows share the prefix `studio:portrait-`. Browser marks use the navigation clock. Loading the body and restoring a portrait can overlap, so adding their individual times would overstate the total. A visible portrait is one milestone. Test immersive session entry, first interaction, cold model loading and speech playback separately.

The [preload tests](../apps/web/src/lib/portraitPreload.node.test.ts) check which public assets the saved shortcut starts early. The [local storage tests](../apps/web/src/studio/portrait/device.node.test.ts) check that a saved launch starts a single read and that an embedded page or an unrelated link leaves the portrait alone. In a production Android XR trace, compare `read` with `restore` to see how much the local read overlaps app startup.

After changing the room lights, run `node packages/core/bake-machine-reflections.mjs --write` and then `node packages/core/bake-machine-reflections.mjs --check` to compare the Android XR reflection texture with the live lights.

## Design sources

[Soulgem](https://github.com/1337hero/soulgem/tree/f288cd98b284e24f1c197ee4b6541d539e18da47) informed the character and voice workflow and the decision to begin playback before complete timing analysis. [Splat Foundry](https://github.com/1337hero/splat-foundry/tree/c947334c317abca9369bd06c5dd375f3a3d25151) informed the separation of appearance correction, motion, fitting and offline compute. The implementation uses Companion's own runtime. No source, portraits or training weights from those projects are bundled.

## Avatar Workshop

For external motion, hand gestures and avatar checks, see [Bringing motion and external assets into Avatar Studio](STUDIO-INTEROP.md). [Motion import scenario](../tests/scenarios/motion-files.spec.ts)

Open **Avatar Studio → Character → Create avatar**. In **Settings → Avatar** the same picker is available. Give the avatar a name, choose a starting face and try **Shuffle** or adjust it by hand. Under **Motion**, play the voice sample and try `Wave then clap`. Choose **Save to Studio** to return to the guide, or **Save & use** in the direct picker. [Integrated editor test](../tests/scenarios/studio-workshop.spec.ts) In Settings, also save the settings to remember the selection. [Browser scenario][browser] · [Picker stories][stories] · [Settings tests][settings]

## Make an original character

In **Profile → Avatar Workshop**, choose a person, elf, fox, rabbit, bear, robot, cat, wolf, stag, dragon or griffin. Choose **Use library characters or photos** to return to the other starting points. **Save & use** keeps the character editable. [End-to-end scenario](../tests/scenarios/workshop.spec.ts) · [Head tests](../packages/creator/src/head.test.ts)

- **Originals** shows editable character portraits. Pick one, open **Face** to change features, makeup or jewelry, then **Hair** for cuts and clips. **Profile → Voice and cloth workshop** opens your current recipe locally. Use **Style → Voice & lip sync** to attach speech. Download from that window for the performance or choose **Apply design in Studio** to send just the design back. [Studio scenario](../tests/scenarios/workshop.spec.ts) · [Speech tests](../packages/creator/demo/check-voice.mjs)
- **Photo** opens the [local photo creator](../packages/creator/CAPTURE.md). Choose a front photo, a numbered turn or a short video. Inspect the result and download its GLB or select **Use in Studio → Use in this tab**. Try **Expression** or **Talk** and swap **Outfit**. Save an original or editable GLB for reopening in Photo. Choose **Lip sync from local audio** for recorded speech. Try **Download live HTML** for interactive wind or **Record cloth to GLB** for one baked action. [Speech](../packages/creator/demo/check-voice.mjs) · [Recorded motion](../packages/creator/src/recordFabric.test.ts) [Face tests](../packages/creator/src/humanFace.test.ts) · [Fitting](../packages/creator/src/humanOutfit.test.ts) · [Fabric guide](../packages/creator/FABRIC.md) [Handoff scenario](../tests/scenarios/workshop.spec.ts) · [Photo tests](../packages/creator/src/human.test.ts)
- **Profile** adjusts proportions. On bipeds you can set shoulder and hip width or choose **Seated in wheelchair**. In **Motion** try **Roll** with the chair, **Walk** on the wolf or **Fly** on the griffin or dragon. These rigs use dedicated motions. Humanoid motion import and Studio cloth simulation require a standing biped. [Scenario](../tests/scenarios/workshop.spec.ts) · [Chair](../packages/creator/src/chair.test.ts) · [Creature](../packages/creator/src/creature.test.ts)
- **Face** adjusts age details, face width and freckles for people and elves. **Hair** offers facial hair and controls for movement. Choose zero for still hair. Animated GLBs record the moving guides. Rest GLBs and VRMs can carry spring data for viewers that support it. [Head](../packages/creator/src/head.test.ts) · [Hair](../packages/creator/src/hair.test.ts) · [Studio export](../packages/core/src/components/studio/hairExport.node.test.ts)
- **Outfit** offers matte, woven, satin and metal finishes. Choose a collar for a creature or try **Community packs** on a biped. Use **Open pack JSON** to add a local pack or open a stack. Reorder or disable layers, then use **Save pack** or **Save stack** to share them. The last enabled wardrobe in the list sets the outfit. [Guide](../packages/creator/PACKS.md) · [Materials and file checks](../packages/creator/src/community.test.ts) · [Round trip](../tests/scenarios/workshop.spec.ts)

Choose **Live GLB** for hair and hem movement that reacts to new animations in a viewer with `VRMC_springBone` support. Choose **Animated GLB** for recorded motion. The [physics guide](../packages/creator/PHYSICS.md) explains which parts move. [External motion tests](../packages/core/src/components/studio/workshopDynamics.node.test.ts) · [Export scenario](../tests/scenarios/workshop.spec.ts)

Choose **Download offline editor** below the character portraits to keep the Workshop as a single HTML file. It needs WebGL 2 for the interactive preview. [Download test](../tests/scenarios/workshop.spec.ts) · [Offline checks](../packages/creator/demo/check.mjs)

Under **Profile → Workshop files**, choose **Recipe JSON** for the [standalone editor](../packages/creator/README.md), **Animated GLB** for the character’s native clips or **Export VRM 1.0** for a standing humanoid with facial expressions. VRM requires an author name and defaults to personal noncommercial use by the author. The file can carry a different set of permissions if you select it. Use the Studio **3D model** button for a rest-pose GLB with Studio clothing settings. [Format tests](../packages/creator/src/creator.test.ts) · [VRM and cloth tests](../packages/core/src/components/studio/workshop.node.test.ts)

To resume a recipe, choose **Import**. To recover one from a Workshop GLB, use **Open Studio GLB → Edit Workshop character**. Seated and four-legged Workshop GLBs reopen as editable recipes automatically. This generates a fresh model from the embedded parameters. Animation and edits made with another tool remain in the input file. [Reopening test](../tests/scenarios/workshop.spec.ts) · [Review of creator options](AVATAR-CREATOR-REVIEW.md)

## Scan a full turn without a preset

1. In **Profile**, choose **360° body scan** and set the approximate camera distance. Keep one person still, facing forward with feet apart and a clear gap between each arm and the waist. Use soft, even light and a contrasting background. Keep the lens level near the waist and frame the hands and shoes throughout. [Scan scenario][browser] · [Coverage tests][surface]
2. For sharper facial texture, choose **Add face close-up** before selecting the orbit. Select a front portrait on its own or include one close-up turned 30–45° to either side, up to three in total. Choose the files together in any order. Use JPEG, PNG or WebP, keep the expression and lighting similar, and keep both eyes and the chin in view. Studio matches each face angle to a different view of the turn. If a side cannot be matched, try a shallower turn or remove that close-up. Each photo adds texture only inside the detected face. Geometry still comes from the full-body views. [Scan scenario][browser] · [Landmark tests](../packages/core/src/components/studio/scanDetail.node.test.ts)
3. Start in front. Move the camera in either direction around one complete circle at a constant radius. Select **Create 360° scan** and choose 8–24 evenly spaced numbered photos in filename order, omitting the duplicate front view. Alternatively, record one steady 3–20 second orbit in MP4, WebM or MOV. Studio samples 16 video views. Retake cropped views or a turn that changes speed, zoom or pose. [Video sampling][capture] · [Scan scenario][browser] · [Geometry checks][surface]
4. Open **Review capture angles** to jump to the weakest outline, or choose a view to check the wrists, armpits, feet, face and back. The percentage compares silhouettes before adding strands. It cannot tell whether the face looks like you. For a poor match check cropping, arm placement and camera height in that view before repeating the scan. [View check](../packages/core/src/components/studio/scanChecks.ts) · [Scan scenario][browser]
5. **Download scan GLB** keeps the new rig and photo texture. Generate a take under **Motion**, or use **Load animation GLB**. Use **Open Studio GLB** to reopen the scan later. **Use in this tab** is temporary. The original design stays under **Back to design**. [Browser scenarios][browser] · [Rig round trip][scanrig]

The scan starts with an empty volume. Camera estimates start from equal angular intervals and approximate scale. Studio adjusts small angle errors when several left-to-right landmark spans agree. [Uneven orbit test][surface] Foreground silhouettes constrain the volume. A surface nets pass extracts the mesh. Local stereo compares textured patches in three visible images. Studio then adjusts visible contours against the original masks, keeping displacements within 7 mm on the normalized body. [Contour tests](../packages/core/src/components/studio/scanContour.node.test.ts) The texture atlas uses the visible masked parts of the frames. Keep exports private. A scan can include identifiable clothing, facial detail and stray pixels near a mask boundary. [Geometry checks][surface] · [Stereo depth tests][stereo] · [Scan scenario][browser]

Expect approximate shape and scale. Reflective fabric, shadows, thin strands, fingers, gaps between limbs and occluded surfaces can be distorted or fused. The rig estimates upper and lower clothing regions on the captured surface and pins shared borders. The scan has no separate body underneath or interchangeable outfit patterns. If the eye and lip landmarks cannot be fitted reliably, you still get the textured surface. Try a better front photo to enable facial animation. [Binding tests][binding] · [Rig tests][scanrig] · [Photo scenario][browser]

For a person turning in front of a fixed camera, Studio estimates angle changes from the shoulders, elbows and wrists. It aligns the limbs to a common pose and gives less weight to outlying views. Large steps, moving hair and changing expressions can still produce seams and clipped geometry. [Uneven turn regression][surface] · [Real capture checks](SCAN-VERIFICATION.md)

**Inspect the face.** Studio samples higher-resolution patches of the head and hands from each available angle. It checks visibility against the surface before combining colours. It follows the raised lid rim and curved lip line using facial landmarks and estimates relative depth along the front camera rays. [Patch tests](../packages/core/src/components/studio/scanTiles.node.test.ts) · [Facial feature tests](../packages/core/src/components/studio/scanFeatures.node.test.ts) Check the number of contributing angles in the preview. If the face appears flat, try more equally spaced views near the front with the same expression. Oblique views on both sides help place the nose on stationary captures. Portrait lighting is adjusted locally before projection. Studio pairs corresponding edges across photographs and corrects differences over a narrow band on either side at full and half resolution. [Seam tests](../packages/core/src/components/studio/scanSeams.node.test.ts) [Detail tests](../packages/core/src/components/studio/scanDetail.node.test.ts) · [Export checks](SCAN-VERIFICATION.md)

**Check the surface in motion.** With 12 or more views, Studio projects visible colours back onto the mesh, reducing the influence of individual outliers. It estimates fine surface relief and roughness, including the eyes, lips and hair. The GLB carries normal and metallic-roughness textures. These estimates can retain shadows from the capture. [Projection tests](../packages/core/src/components/studio/scanRadiance.node.test.ts) · [Material tests](../packages/core/src/components/studio/scanFinish.node.test.ts) · [GLB scenario](../tests/scenarios/avatar-studio.spec.ts)

**Inspect hair and hands.** Select **Left hand** or **Right hand** on a scan and drag to inspect the fingertips. The camera follows the selected hand during playback. [Studio scenario](../tests/scenarios/avatar-studio.spec.ts) [Finger fit tests](../packages/core/src/components/studio/scanHandFit.node.test.ts) When several views agree on the hair mask, Studio builds individual tapered strands in a separate skinned mesh. Image gradients guide the curves, and a separate texture carries colour along the strands. The paths and density are estimates. Up to 56 three-joint guides move groups of strands under gravity, acceleration and breeze. They limit inward motion locally. Individual strands can still intersect each other or the shoulders. [Hair motion and export tests](../packages/core/src/components/studio/hairDynamics.node.test.ts) The hand detector traces up to 21 landmarks per hand across views. Where the wrist can be joined, fingers get individual joints, tapered pads, creases and nails. Each reconstructed finger keeps its own joint weights even where fingertips almost touch. Studio combines visible outlines from several views to estimate finger widths and falls back to knuckle spacing if the outlines are unclear. [Finger profile tests](../packages/core/src/components/studio/scanHandProfile.node.test.ts) Keep both hands open with fingers apart and out of contact with clothing. Check the result message for hands that could not be resolved. [Hair tests](../packages/core/src/components/studio/scanHair.node.test.ts) · [Strand geometry and rig tests](../packages/core/src/components/studio/scanHairStrands.node.test.ts) · [Hand and binding tests](../packages/core/src/components/studio/scanHands.node.test.ts) · [Export checks](SCAN-VERIFICATION.md)

For a multi-height camera rig, use the [local photo preparation steps](SCAN-VERIFICATION.md) before importing the numbered views. Normal photos and videos can go straight into Studio. [Photo and video verifier](../scripts/verify-avatar-scan.mjs)

### Check colour across a turn

The [overlap tests](../packages/core/src/components/studio/scanExposure.node.test.ts) and [surface tests](../packages/core/src/components/studio/scanSurface.node.test.ts) cover how the scan compares the same visible surface across cameras. The scan first balances each camera’s RGB channels. It then uses the same visible points to estimate how brightness changes across the width and height of each view. It applies that adjustment to detailed face and hand crops in the same camera coordinates. The [lighting tests](../packages/core/src/components/studio/scanExposure.node.test.ts) check weak overlap, clipped colours and the overall gain limit. Capture the back and both profiles to supply details hidden in a front view.

Run the [local measurement](../apps/web/qa/scan-exposure.mjs) from the repository root with the web development server on port 5173. Supply registered views in turn order and the camera distance in metres. Keep the images outside the web root.

```sh
PORT=5173 DISTANCE=1.3 node apps/web/qa/scan-exposure.mjs /private/views/{00..15}.jpg
```

On 16 registered photographs from [Yukihiro Iwayama’s full-body dataset](https://github.com/HappyOcean/Full_Body_Photogrammetry), the [held-out comparison](../apps/web/qa/scan-exposure.mjs) measured 62,123 overlapping sample pairs. On a 0–255 scale, the mean absolute channel difference was 14.024 before correction, 13.938 after balancing whole cameras and 12.453 with the vertical brightness correction. The test fits and scores on alternating 4 cm bands. This measures colour agreement where views overlap. It cannot establish the accuracy of unseen geometry or identity.

### Animate a scan

1. Open **Facial animation**. Move **Gaze**, try an expression or play a voice sample. **Try face sample** adds a four-second blink, smile, jaw and gaze sequence. The fitted surface supports 52 named ARKit controls and 14 speech shapes. The eye surfaces are curved patches with photographed irises and estimated margins under the lids. Teeth, tongue and the recessed mouth are inferred. A relaxed mouth and open eyes give the best starting point. [Expression tests](../packages/core/src/components/studio/scanExpression.node.test.ts) · [Studio scenario][browser]
2. Select **Load facial video** for 1–20 seconds of one visible face. Studio samples locally at 20 Hz, retries small faces using a body crop, fills losses of up to six samples and rejects takes with fewer than 75% observed frames. **Download facial animation GLB** saves just the face performance on the rig. **Clear facial animation** or choosing an expression removes that layer. The performance contains named weights and excludes original video frames and audio. [Performance tests](../packages/core/src/components/studio/faceTake.node.test.ts) · [Video verification](MOTION-VERIFICATION.md)
3. Use **Import motion → Load performance video** for whole-body movement. You can use the same clip twice if the face stays visible, or choose different recordings. Alternatively generate body motion from text. The face starts with the body. Longer facial takes are trimmed and shorter ones hold the last sample. For a recording with secondary motion choose **Download animated GLB**. Choose **Download live GLB** to let a compatible host drive the springs. [Playback tests](../packages/core/src/components/studio/hairDynamics.node.test.ts) · [Round-trip verifier](../scripts/verify-avatar-video-motion.mjs)
4. Turn **Mesh-bound Gaussian detail** off to compare with the standard textured surface. Choose **Show photo coverage** and rotate the model. Teal indicates three or more usable colour observations, gold one or two and pink none. Inspect gold and pink areas before a reshoot. Colours give evidence about visibility, without predicting geometric accuracy. [Colour fit tests](../packages/core/src/components/studio/scanSplat.node.test.ts) · [Studio scenario][browser]

Companion reconstructs elliptical Gaussians on moving triangles using the fitted colours and horizontal viewing directions. A triangle's animated edges supply its orientation and spread. The exported `_SPLAT` attribute and scene metadata are specific to Companion. Studio and the WebGL avatar view can render them. Other viewers and the standalone page use the underlying textured mesh. These coefficients come from the supplied views and do not reconstruct unseen regions. [Binding tests](../packages/core/src/components/studio/boundSplats.node.test.ts) · [Measured comparison](SCAN-VERIFICATION.md)

## Fit an editable avatar from photos or video

Open **Profile → Choose photos or video**. Choose up to 12 files of the same person. Use JPEG, PNG or WebP photos up to 12 MB each and optionally one browser-readable MP4, WebM or MOV up to 20 seconds and 80 MB. Studio samples up to 16 video frames, with 24 views total. [Capture tests][capture] · [Photo scenario][browser]

For the closest fit, include one clear portrait, a standing front view with arms slightly apart and both feet visible, and views from both sides and the back. Keep your pose and outfit consistent. In a video, face the camera first and turn a full circle slowly in even light. Show your hairline and relax your lips. Studio reports which views it could use. A portrait alone keeps the starter body. [Capture tests][capture] · [Photo scenario][browser]

Leave **Photographic detail** on for the highest fidelity or turn it off before choosing a file to create a lighter, stylized face. **Face** adjusts proportions, eye color and skin tone. **Hair** changes the cut and color. **Remove likeness** clears the fitted maps and shape. **Undo** restores the previous edit. [Photo scenario][browser] · [Photo tests][fit]

The detailed fitter aligns 468 landmarks to the rig, combines up to five face views and estimates depth. It deforms the head, eyes, teeth and glasses together. It transfers skin detail onto a 2K head texture, leaving openings for the animated eyes and mouth. A masked lighting correction softens broad shadows while retaining fine detail. For short styles, **Photo hair** can also use the best usable side and rear textures on a shell attached to the head. The front hairline must be visible. The shell estimates missing regions. [Lighting test][lighting] · [Hair tests][hair] Uncertain or long styles use the available hair options. [Photo tests][fit] · [Rig tests][rig] · [Photo implementation](../packages/core/src/components/studio/photograph.ts)

Studio uses pose landmarks and a foreground mask to fit the shoulders, waist, hips, limbs and joint pivots. A clear front view is required for the body. Studio measures nine torso and eight leg sections. It combines directions independently so many similar frames do not outweigh a single clear opposing view. With **Photographic detail**, a front and at least one additional direction enable color projection onto the top, sleeves, trousers and shoes. The best masked sample per direction goes into the design. Read the coverage report in Profile and use **Front**, **Left**, **Back** and **Right** to inspect the fit. [Projection test](../packages/core/src/components/studio/fabricMaps.node.test.ts) Use **Outfit → Remove clothing detail** to remove those textures. A single front view gives a smaller shirt patch with **Remove shirt detail**. [Section tests][sections] · [Garment tests][fabric] Set height by hand, since an ordinary camera has no reliable scale. [Body measurements][capture] · [Rig tests][rig] · [Photo scenario][browser]

The result is a photo-textured approximation. The starter mesh still determines the outfit cut and unseen surfaces. Loose clothing can change the estimated proportions. Photorealism from every angle is not guaranteed. Shadows, glasses, bangs and facial expressions can transfer into the texture. Use the turn controls and check **Blink** and **Smile** before saving. [Rig tests][rig] · [Photo tests][fit]

**Privacy** — Processing runs on your device. Saved designs contain fitted measurements, a compressed 512 × 640 masked color map and sometimes a 400 × 300 hair mask with brightness values. Lightweight designs use a 120 × 150 color map. Full-body designs can also include a 128 × 160 shirt patch, measurements, up to four 192 × 416 masked clothing maps and three 224 × 216 hair views. Import accepts designs up to 2 MiB, or 4 MiB with additional clothing or hair views. [Garment tests][fabric] · [Hair tests][hair] Original files, video, audio and file metadata stay out of the library and exports. [Capture tests][capture] Treat your design and GLB as identifiable. For a temporary guide and manual color sampling, use **Add reference photo**. [Local-only and export checks][browser] · [Storage tests][library] · [Map tests][fit]

## Move and dress the avatar

* In **Motion**, describe a movement in English. Try “A person walks forward then waves with their left hand”. Use “then” for up to four actions in sequence. Choose 1–10 seconds with at least a second per action. The model generates 20 frames per second. Add timing, travel and turns with “Walk forward 2 m for 2.5s then turn left 90 degrees for 1.5s”. When every action specifies a duration, the prompt sets the total. Otherwise the untimed actions share the remaining seconds. Explicit distances and angles guide the final hip path and facing. Extreme changes in speed can cause foot sliding. **Compare three takes** ranks alternatives using model confidence, sliding and recognizable cues such as direction, which hand rises and how high it reaches. Clear the checkbox for one faster take. After steering, the rig uses two-bone inverse kinematics to keep planted feet in place. It can guide hand raises, overhead claps and counted claps or waves from one to six. Try “Clap three times for 2s then raise the right arm for 2s then wave twice with the left hand for 2s”. [Motion constraints][motion] Fine hand actions, contacts and unfamiliar prompts can still miss. [Motion tests][rig] · [Animated GLB scenario][browser]
* Try “Walk a 90 degree arc left with a 2 m radius in 8 steps while giving a right thumbs up for 4s then jog a 180 degree arc right with a 1.5 m radius in 10 steps for 4s then walk forward 50 cm in 2 steps for 1.5s”. For side steps, try “Walk a clockwise quarter circle with a 1.5 m radius facing the center in 10 steps for 4s”. The preview lists the radius and distance along the curve. These controls assume level ground. [Motion checks](MOTION-VERIFICATION.md) · [Timing scenario][browser]
* Try “Run 8 steps forward 6 m, right foot first for 3s then turn left 90 degrees in 4 steps for 2s then jog forward 6 steps at 1.5 m/s, left foot first for 3s then stand still for 1s”. These running and jogging controls assume level ground. [Motion measurements and tests](MOTION-VERIFICATION.md)
* To control foot placement, try “Walk 4 steps forward 1.5 m, right foot first while giving a left thumbs up for 3s then take 2 steps back 50 cm, left foot first for 2s”. You can also specify cadence, for example “Walk 4 steps forward at 80 steps per minute”. Check the timing and the leading foot in the motion plan. These controls assume a level floor. [Foot placement and export tests](MOTION-VERIFICATION.md)
* Try “Sidestep right 75 cm for 2s then turn left 90 degrees for 1.5s then walk forward 1.25 m for 2s”. The walk follows the new heading. For height and cadence try “Jump twice 30 cm high for 3s then squat twice 25 cm down for 4s”. A measured standing jump controls shoe clearance. A measured squat controls hip drop. Studio uses the skinned soles to adjust ground contact and estimates knee direction from the rig. The tests check sampled frames and selected interpolated contacts. Unusual acrobatics or simultaneous gestures still depend on the generated pose. [Motion tests][motion]
* Try “First throw four alternating punches starting with the left hand for four seconds, next do two alternating front kicks starting with the right foot for three seconds.” Straight punches, forward reaches and front kicks accept a side, starting limb and counts up to six. Allow at least one second per action, 0.3 seconds per arm extension and 0.5 seconds per kick. Take ranking checks the timing, extent and side of each extension. Object interactions, roundhouse and side kicks still rely on the model. [Motion tests][motion]
* Combine gestures with travel using “Walk forward 1.5 m while waving twice with the left hand and punching three times with the right hand for 4s then squat twice 20 cm down while reaching forward three times with the left arm for 3s”. Each hand has its own timing and count. You can also schedule separate movements on one arm. Try “Sidestep right 75 cm for four seconds while raising the left hand twice in the first half and punching twice with the left hand in the second half”. Give conflicting gestures different time windows. Use “feet planted” for a stationary action. [Timing, wrist and foot tests][motion]
* On a rig with finger joints, try “Walk forward 1 m while pointing forward twice with the right hand and showing a peace sign with the left hand for 3s then stand still and give a right thumbs up while making a left fist for 2s then show both open palms for 2s”. Choose seven seconds. The motion planner adds timed finger poses to the generated movement. Pointing, peace signs, thumbs up or down, fists and open palms work on either hand. Gripping an object still needs manual contact checks. [Gesture and export tests][motion]
* Select **Generate motion**. The preview stays centered. Both **Download live GLB** and **Download animated GLB** preserve travel. Export before closing the editor, since the library keeps the design and discards the take. [Motion tests][rig] · [Animated GLB scenario][browser]
* In **Outfit**, choose **Cotton**, **Silk**, **Denim** or **Off**, then adjust **Breeze**. Try **Draped cape** to see the cloth from behind. Play a motion to see inertia and folds. The fitted shirt and trousers stay close to the animated body. The cape hangs from the shoulders and collides with simplified torso, limb and hip shapes. Fast or extreme poses can still cause clipping. The solver runs in the editor and on the saved Companion avatar. Pausing the preview pauses cloth, and the live scene respects reduced motion. Use **Download cloth test GLB** for a four-second turn, or generate a motion for your own take. [Cloth tests][rig] · [Scene check][browser]

## What can I take with me?

| Choice | What it keeps |
| --- | --- |
| **Save & use** | A local library entry for this browser, including the design and a rendered portrait. Select the card and **Edit avatar** to change it, save a copy or delete it. Clearing site data removes the library. [Storage tests][library] · [Browser scenario][browser] |
| **Design** | An editable `.companion.json` file containing choices such as face, hair, outfit, proportions, role and default voice. Use **Import** in another copy of the app. The importer checks the version, permitted parts, colors and ranges. [Storage tests][library] · [Browser scenario][browser] |
| **3D model** | A rigged GLB with colors or textures and facial morph targets, built in the rest pose. Enabled clothing includes the live solver data and spring joints. [Spring loader test][springs] The preview clips, voice and role stay separate. Models built from library characters contain the Ready Player Me credit. Workshop models contain a recipe. [Workshop round trip](../packages/core/src/components/studio/workshop.node.test.ts) The [bundled models' noncommercial terms](../NOTICE.md#ready-player-me-avatars) still apply. [GLB round trip][browser] |
| **Download scan GLB** | The full-body scan with the measured skeleton, a photo atlas, pinned clothing regions and, when available, face and gaze controls, hair guides, skinned strands and view-dependent colour coefficients. Use this file to reopen a scan. [Scan scenario][browser] · [Binding tests][binding] |
| **Download live HTML** or **Download scan HTML** | One offline WebGL 2 page containing the avatar, skeletal animation controls, recorded facial channels, dynamic hair and a cloth solver. Open it directly in a browser. The scan uses the original GLB. Choose Motion for a page containing your generated take. The file includes your likeness and textures. [Browser export test](../tests/scenarios/avatar-studio.spec.ts) · [Morph replay test](../scripts/portable-cloth/test-shapes.mjs) · [Binary embedding tests](../packages/core/src/components/studio/standaloneCloth.node.test.ts) |
| **Download live GLB** | An animated rig with the selected take, or a four-second test from Outfit. Includes surface constraints and optional VRMC_springBone joints with collision capsules between strips of each garment. Requires an enabled fabric. [Spring loader test][springs] · [Browser scenario][browser] |
| **Download animated GLB** | Rig, appearance, body animation, travel and the simulated shirt, trousers and optional cape. **Off** skips cloth recording. The prompt stays out of the file. [Animated GLB check][browser] · [Playback tests][rig] |
| **Download cloth test GLB** | The dressed avatar turning gently for four seconds, with cloth motion recorded from the selected fabric and breeze. [Playback tests][rig] · [Browser scenario][browser] |

## Use new animations with live cloth

1. In **Profile**, select **Open Studio GLB**. Use a self-contained export up to 96 MiB. Studio reads embedded resources locally, checks the garment data and removes recorded cloth weights before simulation. [Live cloth tests][live] · [Browser scenario][browser]
2. Play the embedded animation, try a built-in move, generate a fresh take or choose **Load animation GLB** to use the first compatible skeletal animation. The preview follows the hips and keeps the original fabric settings. With active cloth, choose **Record animation and cloth to GLB** for an imported clip of up to two minutes. Studio fits the clip to a fresh copy of the rig and saves its folds and motion together. You can repeat this for other motions without changing the source file. [Browser scenario][browser] [Imported motion tests][preview] · [Re-export tests][live]
3. Choose **Use in this tab** to bring the imported rig to the main scene with live clothing. The saved avatar selection survives a reload. **Back to design** returns to the previous editable design. [Browser scenario][browser]

**GLB compatibility** — The [glTF 2.0 specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) defines skins, animation and morph weights. It does not require a cloth simulator. Companion reads versioned particle and vertex mappings, inverse masses, stretch and bend constraints, fabric settings and collision capsules from scene extras. It evaluates the cloth after the skeleton moves. In other engines, **3D model** and **Download live GLB** provide optional [VRMC_springBone 1.0](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_springBone-1.0/README.md) chains with skinned garment joints. Engines must load the extension on GLBs and update its springs. These approximate secondary motion at hems and along the cape. They do not simulate surface folds or Companion wind. Ordinary viewers can ignore the extension and display the skinned rig. Choose the recorded export when the target viewer lacks physics. [Pixiv loader test][springs] · [Constraint tests][live]

### Self-collision in a GLB

For a viewer that loads [VRMC_springBone](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_springBone-1.0/README.md), use **Download live GLB**. Moving capsules on the cape and hems push other strips of the same garment away as the skeleton moves. Collision is one-way between strips to avoid circular dependencies. The [independent loader test][springs] drives this directly from the file. For scans with both trouser cuffs, run `node packages/core/scripts/verify-cloth-contact.mjs /private/live.glb` to compare spring tip separation with and without these contacts on a [replacement pose](../packages/core/scripts/verify-cloth-contact.mjs).

Studio checks moving vertices against triangles and moving edges against other edges, within a garment and between garments. The solver works on the simulation mesh, which can have many fewer vertices than the displayed clothing. It uses 4 mm contact spacing on fitted garments and 8 mm on capes. Pinned layers, thin details and extreme poses can still intersect. The spring extension alone cannot run these surface checks. Choose **Download animated GLB** for a single file that replays their result wherever the viewer supports the animated morph targets. [Contact tests](../packages/core/src/components/studio/selfCollision.node.test.ts) · [Playback and timing checks](EXTERNAL-CLOTH.md)

### Other animation systems and plain WebGL 2

Download **Portable cloth module** with a live GLB. Feed it the current skeleton transforms after each pose, then stream the resulting panel positions and normals to the renderer. The example includes a local GLB picker and replacement motions. Viewers that ignore the cloth data need the recorded export for the original garment movement. [Integration guide](EXTERNAL-CLOTH.md) · [Node and WebGL 2 tests](../scripts/test-portable-cloth.mjs)

### PlayCanvas, Babylon.js and Three.js

Under **Outfit** or beside a cloth-enabled scan, download **PlayCanvas cloth module**, **Babylon.js cloth module** or **Three.js loader plugin** with the GLB. In PlayCanvas use `await loadStudioAvatar(app, file)` and `avatar.play(track)` to run a replacement AnimTrack. [PlayCanvas GPU and wind checks](../scripts/test-playcanvas-cloth.mjs) Use `loadStudioAvatar` in Babylon.js or register `CompanionClothPlugin` on a Three.js `GLTFLoader` and use its cloth mixer. The engine runs the solver after posing, including for new animations. Keep the original GLB so the garment and joint mappings are intact. For fast poses, check for clipping. [Setup for all three engines](EXTERNAL-CLOTH.md) · [Offline playback and replacement tests](../scripts/test-engine-cloth.mjs)

### Godot 4

Download the **Godot cloth component** beside a scan or under Outfit. Attach `CompanionCloth.gd` to a Node3D and set **Source** to the local Studio GLB with fabric enabled. Run the scene. The component reads the constraints and updates the garments as the skeleton moves, including motion added in Godot. For an exported game, keep the raw file available as described in the [Godot setup and checks](EXTERNAL-CLOTH.md). [Replacement clip test](../scripts/verify-godot-cloth.gd) · [Example project](../scripts/godot-cloth-example)

### Native Unity cloth

Choose **Unity cloth importer** in Outfit or beside an open rig with fabric enabled. Put the downloaded C# file in `Assets/Editor/` in a Unity 6 project. Use **Assets → Import Companion GLB with cloth...** to generate a prefab. Play a compatible animation on the imported skeleton. The prefab runs with native Unity Cloth and can move to a project without the importer. [Instructions and limitations](EXTERNAL-CLOTH.md) · [Play Mode tests](../scripts/VerifyUnityCloth.cs)

### Native Blender cloth

1. Download the **Blender cloth add-on** in Outfit or beside an open live rig. In Blender, install [companion_cloth.py](../packages/core/studio-assets/companion_cloth.py) from disk in Add-ons preferences and enable it. Use **File → Import → Companion avatar with cloth (.glb)** with a scan or live export. The importer creates native cloth modifiers, attachment weights and moving body colliders. [Blender integration test][blender]
2. Play from the first frame. Save as a `.blend` to keep the editable physics. After changing the armature action, restart at the first frame with any previous bake cleared. The saved scene runs without Companion or the import add-on. Dense scans can take longer than real time. Blender computes its own fabric response, so the folds will differ from Studio's. [Reload and replacement-animation test][blender]
3. To exercise the same handoff locally with Blender installed, use the following command with a Studio export. It creates a framed sample scene, reloads it and checks new motions with the importer disabled. [Test script][blender]

```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
  --python scripts/test-blender-cloth.py -- avatar.glb avatar.blend
```

### Optional offline tools

1. In **Outfit**, select **Download offline player**. Open the saved HTML file in a WebGL 2 browser. It includes Three.js and the same cloth solver used by Studio. [Offline browser test][browser]
2. Choose your exported **Avatar GLB**, then a different **Animation GLB**. Use an animated Studio export or a compatible humanoid skeleton with named joints. Files must be self-contained GLBs up to 96 MB. The player maps the joint rotations and hip path to the avatar. [Offline browser test][browser] · [Rig tests][rig]
3. Select a clip, adjust **Fabric** and **Breeze** and orbit the character. The player ignores recorded cloth weights and computes new garment movement after each animation update. Choose **Off** to compare. For a viewer that only plays recorded animation, choose **Download animated GLB** in the player. This records the new take and selected fabric in a separate GLB. Recording supports clips up to 60 seconds. The original file stays unchanged. [Playback tests][rig] · [Offline browser test][browser]

For manual stepping in a Three.js project, download the **Three.js module** beside the player. Import it with your project's `three` dependency. Attach once to a freshly loaded Studio scene in bind pose, before rendering. Use `liveClip` for clips that contain recorded cloth. For another already-bound clip, use the same mixer and call `reset()` when switching takes or seeking. [Playback tests][rig] · [Runtime](../packages/core/src/components/studio/liveCloth.ts)

```js
import { AnimationMixer } from 'three'
import { attachCloth } from './live-cloth.mjs'

const cloth = attachCloth(gltf.scene)
const mixer = new AnimationMixer(gltf.scene)
mixer.clipAction(cloth.liveClip(gltf.animations[0])).play()

function update(secondsSinceLastFrame) {
  mixer.update(secondsSinceLastFrame)
  cloth.update(secondsSinceLastFrame)
}
```

**Cloth playback in other viewers** — The [exporter](../packages/core/src/components/studio/bakeCloth.ts) runs 60 simulation steps per second. Short recordings normally use 20 garment shapes per second. When the shape budget is smaller, the exporter selects key folds and fits mixtures of up to four shapes per weight key. It keeps up to 601 weight samples per garment. Viewers that cap the number of morph targets or ignore [weight animation](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#reference-animation-channel-target) may miss details. Even with full playback support the folds are an approximation of the simulated take. New forces or motions require another recording or a live solver. [Short fold tests](../packages/core/src/components/studio/clothTrack.node.test.ts) · [Playback test][rig]

Run `node scripts/verify-cloth-recording.mjs /private/recorded.glb` from the repository root on a Studio recording. The [measurement script](../scripts/verify-cloth-recording.mjs) replays the skeleton with new cloth simulation and compares every garment vertex with the recorded offsets at 60 Hz. The second comparison uses the same number of shapes sampled uniformly. Both report root mean square error in millimetres in bind space.

A connected language model can receive the chosen name and role as part of the character prompt. Voice settings take priority over the character's default voice. The recorded example demonstrates a Kokoro voice, and the voice available during conversation depends on the configured engine. [Role test][library] · [Voice selection tests](../packages/core/src/services/characters/castVoice.node.test.ts)

## Local installation

The normal app build runs [pack-assets](../scripts/pack-assets.mjs). It copies versioned assets into `/assets/studio-v1/` and splits the motion weights into two files for static hosting. The editor fetches models from the app's own origin when you use the tools. A locally served build needs no external inference service or API key. A first visit to the hosted site still requires access to the site. The [browser test][browser] blocks off-origin requests and non-GET requests during fitting and generation. [Redistribution notices](../NOTICE.md#avatar-studio-models)

| Asset | Pinned source |
| --- | --- |
| Face detection and fitting | [Google Face Landmarker float16 v1](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task) with [MediaPipe Tasks Vision](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker/web_js) 0.10.17 |
| Multi-view finger landmarks | [Google Hand Landmarker float16 v1](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) |
| Body landmarks and silhouette | [Google Pose Landmarker Lite float16 v1](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task) with [model checksum](../packages/core/studio-assets/NOTICE-vision.txt) |
| Hair segmentation | [MediaPipe ImageSegmenter Hair](https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Hair) with [model checksum](../packages/core/studio-assets/NOTICE-vision.txt) |
| Text-to-motion weights | [SprongMotion-14M 1.0, Q8_0](https://huggingface.co/SegerEnd/SprongMotion-14M/tree/f1c84bf0819fc408fd27187c3ecfd323e3e9412c) |
| CPU inference | [SprongMotion standalone WebAssembly 1.1.0](https://github.com/SegerEnd/sprongmotion-runtime/releases/tag/v1.1.0) in a dedicated worker |

## Review of the ten projects

The main gap was the path from choosing a stock character to creating one, checking how it performs and keeping it. **Humanoit** and **MPFB** give the closest examples of that editing workflow. For Companion, fitting compatible parts from the existing catalog preserves the skeleton used by the scene and the facial shapes used for speech. [Rig tests][rig] · [Browser scenario][browser]

The links below pin the upstream revisions reviewed. This earlier source and documentation review predates the [motion import tests](STUDIO-INTEROP.md#repeat-the-checks). The model dependencies used for the implementation are listed above.

| Project | What stood out | What changed in Companion and where the comparison ends |
| --- | --- | --- |
| [OpenPersonGS](https://github.com/justianbuilds/OpenPersonGS/blob/09762d433829bfb283a86b3ef3408996728ad128/README.md) | A single image leads to a Gaussian portrait. Its [viewer builder](https://github.com/justianbuilds/OpenPersonGS/blob/09762d433829bfb283a86b3ef3408996728ad128/viewer/build.py#L220-L228) includes the reference image. | An uploaded portrait produces a fitted skinned mesh with a masked texture. The original image is excluded from exports. [Browser scenario][browser] |
| [Humanoit](https://github.com/azakhary/humanoit/blob/36021fae83065b0112b2a4b4ccc165bb79826857/README.md) | Browser character editing, a [game skeleton](https://github.com/azakhary/humanoit/blob/36021fae83065b0112b2a4b4ccc165bb79826857/src/rig/game.js) and [expression targets](https://github.com/azakhary/humanoit/blob/36021fae83065b0112b2a4b4ccc165bb79826857/src/character/expressions.js). | Change the face, hair, outfit, proportions and glasses while retaining Companion's joint and speech conventions. Preview and export use separate rigs, so the current gesture never changes the rest pose. [Rig tests][rig] · [GLB round trip][browser] |
| [MPFB](https://github.com/makehumancommunity/mpfb2/blob/30c159e4632ce72a6c0c6ec9650987cf432608cc/docs/fileformats/human_preset.md) | Blender's human editor separates a reusable preset from final mesh geometry. | The versioned design supports later edits, copying and transfer. The file is specific to Companion. [Storage tests][library] |
| [Anyone3D](https://github.com/CharlieDreemur/Anyone3D/blob/d018c7d8dbb6cc97aa5fa71e345fc4a360fb877c/README.md) | [Head fitting](https://github.com/CharlieDreemur/Anyone3D/blob/d018c7d8dbb6cc97aa5fa71e345fc4a360fb877c/scripts/fit.py) uses landmarks and Blender. Expression and silhouette checks help find problems hidden by the front view. | The photo fit adjusts the face, chin, eyes, nose, brows and lips. Check side views and try a blink or smile. The main proportions remain editable. [Rig tests][rig] · [Browser scenario][browser] |
| [charbaby](https://github.com/directed-games/charbaby/blob/cc93f6225e5e929a9e40f76e92c49c9fb28e04a9/README.md) | The reference-photo pipeline has [GLB conformance checks](https://github.com/directed-games/charbaby/blob/cc93f6225e5e929a9e40f76e92c49c9fb28e04a9/src/charbaby/export/glb_conformance.py). Its README flags visual validation and a clean end-to-end run as outstanding. | A browser test exports the avatar, checks bones, morph names, embedded images and credits, then reopens the GLB on stage. The photo and animated export scenario also checks the fitted rig. [GLB round trip][browser] |
| [GarmentCode](https://github.com/maria-korosteleva/GarmentCode/blob/3b3c23cff7fb541238da3bfa3dbe8263ab8a97eb/ReadMe.md) | [Parametric garment programs](https://github.com/maria-korosteleva/GarmentCode/blob/3b3c23cff7fb541238da3bfa3dbe8263ab8a97eb/assets/garment_programs/meta_garment.py) construct sewing patterns for different measurements. | The studio offers fitted looks, adjusts the covered body and clothing together, and recolors top, bottom and shoes independently. Its cloth solver simulates existing garments and an optional cape. Pattern drafting remains outside the editor. [Rig tests][rig] · [Picker stories][stories] |
| [Conversational Avatar](https://github.com/scottonanski/conversational-avatar/blob/5a1c2f24ae28758ebdedc9c64a89c6fbb6ba2c78/README.md) | K.A.T.E. combines a persistent character, voice and [idle behavior](https://github.com/scottonanski/conversational-avatar/blob/5a1c2f24ae28758ebdedc9c64a89c6fbb6ba2c78/app/animation/idle_bank.py). | Set a role and default voice, then audition a timed speech sample on the draft. Companion's existing conversation and speech services take over after selection. [Role test][library] · [Browser scenario][browser] |
| [HY-Motion 1.0](https://github.com/Tencent-Hunyuan/HY-Motion-1.0/blob/c71ea6c694d8f221c742ff435d9447fa88f91707/README.md) | Prompt-to-skeleton motion generation. The project lists 24 GB of VRAM for Lite and 26 GB for the standard model. | SprongMotion runs on a CPU with ordered actions and an optional comparison of three takes. Small-model output can miss fine finger work, contacts or complex actions. The separate sequence player still accepts up to six named moves. [Motion tests][rig] · [Sequence test][browser] |
| [Handcraft](https://github.com/kevintngo/handcraft/blob/af2c578e6489afe88bf5dcc092a5da5cac11be68/README.md) | Hand-specific motions and object paths make contact and handedness worth testing separately. | Wave, point, clap or check both hands on the pads. Each pad responds to palm proximity. This does not model finger pressure or grasp force. [Contact tests][rig] |
| [COSMI](https://github.com/ptrvilya/cosmi/blob/c16a5cec091a24f4580c0e76009a7b809f1c3ba0/README.md#code) | Composes multi-object interactions. The reviewed revision announces a future release of the code, models and dataset pipeline. | **Touch pads** uses Companion's reach solver to alternate between two fixed targets. Real scene pickup and placement use the [existing stage logic](../packages/core/src/components/scene/environment/scenes/props.node.test.ts). There is no COSMI inference dependency. [Contact tests][rig] |

## Verification

Run the focused checks from the repository root. The browser scenario uses the project's scripted conversation mode.

```sh
pnpm exec vitest run packages/core/src/components/studio/
pnpm run --silent check:stories
pnpm exec playwright test -c playwright.config.capture.ts tests/scenarios/avatar-studio.spec.ts
```

[surface]: ../packages/core/src/components/studio/scanSurface.node.test.ts
[stereo]: ../packages/core/src/components/studio/scanStereo.node.test.ts
[scanrig]: ../packages/core/src/components/studio/scanRig.node.test.ts
[binding]: ../packages/core/src/components/studio/scanBinding.node.test.ts
[blender]: ../scripts/test-blender-cloth.py
[browser]: ../tests/scenarios/avatar-studio.spec.ts
[stories]: ../packages/core/src/components/control/AvatarPicker.stories.tsx
[settings]: ../packages/core/src/components/control/SettingsPanel.dom.test.tsx
[rig]: ../packages/core/src/components/studio/assemble.node.test.ts
[library]: ../packages/core/src/components/studio/library.dom.test.ts
[capture]: ../packages/core/src/components/studio/capture.node.test.ts
[fit]: ../packages/core/src/components/studio/likeness.node.test.ts
[sections]: ../packages/core/src/components/studio/bodySections.node.test.ts
[fabric]: ../packages/core/src/components/studio/fabricCapture.node.test.ts
[lighting]: ../packages/core/src/components/studio/lighting.node.test.ts
[hair]: ../packages/core/src/components/studio/photoHairViews.node.test.ts
[motion]: ../packages/core/src/components/studio/motion.node.test.ts
[springs]: ../packages/core/src/components/studio/springRig.node.test.ts
[live]: ../packages/core/src/components/studio/liveCloth.node.test.ts
[preview]: ../packages/core/src/components/studio/previewRig.node.test.ts
