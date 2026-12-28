# Create a human from photographs

Open **Photo** in the [offline editor](README.md). Use material you can share and obtain the person's permission. The editor processes the files on this device. The exported GLB contains a recognizable likeness, clothing, a texture atlas that can include background fragments and any credit you enter. Inspect it before sharing. [Photo tests](src/human.test.ts) · [File reader](demo/photographs.ts) · [Offline check](demo/check.mjs)

## Prepare the capture

Use even light, a fixed camera height around the middle of the body and a simple, contrasting background. Fit the head and both feet in every frame. Hold a relaxed pose with the arms away from the torso and a gap between the legs. Keep the distance, pose and lighting steady.

| Input | How to take it | What to expect |
| --- | --- | --- |
| One front photo | Face the camera. Use a clear full-length image. | Estimated depth. The sides and back reuse visible colors and cannot recover unseen details. |
| 4–24 views | Start at the front. Number the files in order around one full circle at equal intervals. For four views use front, side, back and the other side. Omit the repeated front. | The editor builds a surface from silhouettes and projects the views onto it. More consistent angles improve coverage. |
| One 1–40 second video | Start at the front and make a single, steady turn. Avoid pauses. | The editor samples 12 frames. The browser must be able to decode the file. Try MP4 or WebM. |

Use JPEG, PNG or WebP up to 32 MB per photo. Numbered images sort naturally, so 2 precedes 10. [Input checks](demo/photographs.ts) · [Geometry and texture tests](src/human.test.ts)

## Create and inspect

1. Choose **Detect person locally** for an ordinary photo. For a PNG cutout or a uniform background, try **Transparent or plain backdrop**. If detection misses a frame, check the framing or use cutouts.
2. Set the direction to match where the nose moves on screen just after the front view. Enter the person's height in centimetres and the distance from camera to person in metres. Distance affects perspective for multiple views.
3. Set **Shirt** for slight spring movement at the top's lower edge. Enable **Rear hair** only for hair covering the back of the head. These approximations deform parts of the same captured surface. They need a viewer with [spring support](PHYSICS.md). [Spring tests](src/humanSprings.test.ts)
4. Select **Create photo avatar**. Drag or use the arrow keys to turn the model. Home returns to the front. Use **Orbit** to review a full turn and **Face view** to inspect expressions. For multiple views, **Review original silhouette fit** jumps to the angle you select. Each percentage compares the projected hull to the input mask at that angle. Inspect the lowest one first. [Coverage tests](src/humanSeams.test.ts) · [Capture controls](demo/photoMode.ts)
5. Choose **Talk** to preview a silent speech loop or **Wave** for a smiling greeting. **Expression** overrides the current facial pose for inspection. Select **Follow motion** to return to the clip. A fitted face supports 52 expression controls and 14 speech shapes. The mouth includes a recessed interior. The eyes use the photographed surface. Small faces and missing landmarks use estimated proportions. [Expression tests](src/humanFace.test.ts)
6. Try **Outfit**. Choose Original, Vest, Jacket, Jersey, Cape or Apron. The fitted tops use your measured surface. The cape and apron also have separate simulated panels. Set the fabric and trim colors. Adjust **Wind** and check the drape from behind or in profile. [Fitting tests](src/humanOutfit.test.ts) · [Cloth tests](src/fabric.test.ts)

7. Choose **Lip sync from local audio** to fit a recording of up to 60 seconds and 24 MiB. Play or seek the audio to inspect movement. The local solver estimates speech shapes from sound. It cannot recover exact words, expressions or identity. To send audio with a **live HTML** file, explicitly select the audio checkbox. A GLB keeps the Voice animation only. [Voice tests](src/humanVoice.test.ts) · [Offline export and reimport](demo/check-voice.mjs)

## Save and return

Add the photo credit before downloading. Keep the input files if you want to change the capture settings. [Round-trip check](demo/check.mjs)

| File | How to use it |
| --- | --- |
| Original or editable GLB | With Original selected, choose **Download animated GLB**. With a replacement outfit, use **Save editable GLB** to save the base with its original clothes. Next time use **Photo → Open editable photo GLB** and choose a different outfit. [Importer](demo/reopen.ts) |
| Dressed GLB | **Download animated GLB** saves the selected garment and the body, including Idle, Walk, Wave and, with a face rig, Talk. Manual preview expressions stay out of the animation. The GLB stores cloth pins for compatible runtimes. [Rig writer](src/human.ts) · [Cloth verification](FABRIC.md) |
| Record cloth to GLB | Pick a motion and set wind. Replay its recorded folds in a viewer with animated morph targets. Rest uses Idle. [Recording tests](src/recordFabric.test.ts) |
| Live HTML | With any supported top, choose **Download live HTML**. Open the file locally with WebGL 2 to play with wind and motion. **Open motion GLB** imports compatible bone rotations from a second embedded GLB up to 96 MiB. **Save GLB** extracts the original model. [Offline runtime](demo/live.ts) · [Intersection check](demo/verify-fabric.mjs) |

The live simulation handles fitted tops with collision shells and loose panels using their rendered triangles. A new motion requires a compatible [fabric runtime](FABRIC.md) for a new physical response. A spring-bone loader alone handles only optional shirt and rear hair guides. Treat a dressed file as sensitive even if the replacement garment hides the photographed one. The texture atlas can retain the original colors. [Wardrobe tests](src/humanOutfit.test.ts) · [Spring tests](src/humanSprings.test.ts)

## Judge a reconstruction

The multi-view fit estimates the camera's vertical offset and evaluates oblique views when shaping the surface. Texture projection uses additional head space in the atlas and checks competing views to reduce color contamination. [Reconstruction](src/humanHull.ts) · [Texture selection](src/humanTexture.ts) · [Surface tests](src/human.test.ts)

Changing camera exposure can leave a stripe where projected textures meet. Workshop adjusts color near shared edges and gives the frontal face a separate high-resolution texture region when the front view is large enough. The GLB records mean absolute per-channel differences from the shared average, before and after correction, under `scene.extras.captureRig.seams`. Compare the same input across runs. The statistic describes those sampled seams only. [Seam tests](src/humanSeams.test.ts)

For an independent shape check on an even set of 8–24 numbered pictures, run the following with Playwright Chromium installed. Use actual height and distance in metres. [Held-out verifier](demo/verify-views.mjs)

```sh
node demo/verify-views.mjs /path/to/views --height 1.75 --distance 3.5
```

This fits every other angle and measures the intersection over union of silhouettes on the unused angles. The editor's per-view percentages use all input angles for fitting. Neither establishes identity or photorealism. A silhouette cannot recover every concavity. Fingers can fuse, edges can pick up the backdrop and mismatched views can cause double features. Inspect shoulders, feet, the jaw and the back. Loose original clothing affects the replacement's outline. This workflow has no independent finger rig, community packs or VRM export. [Capture tests](src/human.test.ts) · [Export checks](demo/check.mjs)

## Build options

The [build](demo/vision.mjs) looks first in `vision/` beside this file, then for the equivalent files in the Companion workspace. Without the local model it builds the cutout and plain background option. For automatic detection the source kit includes the following files under `vision/` with the MediaPipe Apache 2.0 notices.

- `pose_landmarker_lite.task`, `face_landmarker.task`, `LICENSE.txt` and `NOTICE-vision.txt` from the workspace's `packages/core/studio-assets/`
- `vision_bundle.mjs`, `wasm/vision_wasm_internal.js` and `wasm/vision_wasm_internal.wasm` from `@mediapipe/tasks-vision`

Run `pnpm build`. The [bundler](demo/bundle.mjs) embeds the runtime, model and notices in the HTML. The ESM library accepts preprocessed views directly. For each ordered view supply `pixels` as ImageData, `alpha` as a one-byte foreground mask per pixel from 0 to 255, and optionally `points` as normalized pose landmarks and `face` as normalized face landmarks in the full front frame. [Mask preparation](src/humanMask.ts) · [Capture tests](src/human.test.ts)

```js
import { captureHuman, dressHuman, poseHumanFace, exportHuman, releaseHuman } from './dist/creator.mjs'

const avatar = captureHuman(views, { height: 1.75, distance: 3.5, cloth: true })
try {
  dressHuman(avatar, 'cape', '#5e2748', '#edbf75')
  poseHumanFace(avatar, { eyeBlinkLeft: 1, mouthSmileRight: 0.65 })
  const glb = await exportHuman(avatar)
  // Save the ArrayBuffer locally.
} finally {
  releaseHuman(avatar)
}
```
