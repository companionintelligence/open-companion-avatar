# Character lab

Choose a fitted human in Avatar Workshop and open **Character lab**. Drag the model or press the left and right arrow keys to inspect it. **Apply design** returns the edited appearance to the workshop. Save the profile and export any motion before leaving. [Offline browser scenario](demo/check-lab.mjs)

## What you can make

1. **Profile** — Name the character and describe them. Paste or select up to six photos of one person. Click a thumbnail to make it the first photo. **Match references** samples color and estimates style choices across the set. The first image supplies arm directions when shoulders, elbows and wrists are visible. Check the result and edit the controls. Portrait crops can lack a detectable outfit. A single image cannot show the back of a garment. [Reference matching](demo/labReference.ts) · [Pose tests](src/labData.test.ts)
2. **Face** — Fit a shared shape and skin from up to six photos. Check the shape in clay, inspect which skin came from the photos, or capture a facial performance from a short local video. [Instructions and held-out results](PHOTO-FACES.md) · [Offline workflow check](demo/check-face-lab.mjs)
3. **Assets** — Select hair, outfit, shoes or pose. **Save asset** adds a reusable item to the selected category. **Asset PNG** creates a white-background image. To dress another character, load the character first, then select saved assets. Apply shoes last if you want to override the outfit's pair. [Library tests](src/labData.test.ts)
4. **Cards** — Choose a template, preview, export a full-size PNG or save a local gallery entry. The scene portrait uses the current camera angle. Words such as “night” or “warm” in scene notes select a background. Use the live model to inspect the design from other angles. [Layout code](demo/labScene.ts) · [PNG checks](demo/check-lab.mjs)
5. **Motion** — Try “Walk forward then wave with the right hand and smile” with four seconds and seed 42. A local worker evaluates three candidates for travel, hand height, changes of level, foot slip and sudden acceleration. Use “then” to chain up to four actions. Specify a duration with “for 2 seconds”. Short English action descriptions work best. Gestures, facial cues, contact adjustment and retargeting are separate passes. [Prompt, playback and contact tests](src/performance.test.ts)

**Save locally** stores a copy of your reference images with that character in the browser. A library backup contains those pictures. Protect it like the source photos. Saved assets and gallery entries omit the photos. Restore or merge a backup with **Library files**. The browser can clear storage or assign a different store to a moved HTML file. Keep a backup before moving or upgrading. The 150-entry and 48 MiB limits apply to the library as a whole. [Storage code](demo/labData.ts) · [Offline persistence test](demo/check-lab.mjs)

**Inspect SnapHead GLB** accepts a static, self-contained SnapHead reference up to 64 MiB. Compare the textured and clay images at the same angles. **Back to 3D** returns to your rig. The inspection makes no edits and saves no model. For a JSON inventory use `node demo/inspect-snaphead.mjs Head.glb` with an optional companion USDZ as the next argument. [Reader tests](src/snapHead.test.ts) · [Browser preview](demo/labHead.ts)

## Comparison with SleepyZone

The [reference workflow](https://github.com/sleepy-zone/sleepy-character-lab#features) combines an image generator with a desktop extension. This implementation renders the actual 3D rig. The following comparison distinguishes shared workflows from differences in output.

| Workflow | Companion implementation and verification | Remaining difference |
| --- | --- | --- |
| Profiles and reference photos | English and Chinese lab controls, editable profile suggestions, multiple photos, local search and saved copies. [Profile and library](demo/lab.ts) | Suggestions use the current wardrobe and hair. No regional name model or generated backstory. Motion prompts use English. |
| Reference cards | Classic 1600 × 1200, Studio 1800 × 1200, white lineup 1920 × 1080 and outfit study 1800 × 1200. The outfit study includes front and back garment views, a collar, shoes and five sampled colors. [PNG size and garment checks](demo/check-lab.mjs) | Preview by selecting a layout. Detail crops are fixed. The outfit is one of the available meshes. |
| Asset library | Four searchable categories, independent footwear and isolated PNGs. [Item application tests](src/labData.test.ts) | The detector infers approximate colors and preset styles. It cannot recover exact garment patterns, shoes, hairstyles or a complete articulated pose from arbitrary references. No external pose service. |
| Single-character scene | A 1080 × 1440 portrait, pose, outfit, background controls and a saved gallery. [Scene renderer](demo/labScene.ts) | Four procedural backdrops. Free-form scene painting and image synthesis are outside the renderer. |
| Turntable | Full, half and quarter speed, face or body view, drag, zoom and orbit. [Viewport](demo/lab.ts) | The reverse view shows the mesh. [SleepyZone’s experiment](https://github.com/sleepy-zone/sleepy-character-lab/tree/main/research) synthesizes unseen angles. Neither demonstrates measured 360° likeness. |
| Portability | Local JSON backup and merge, PNG, self-contained interactive HTML and animated GLB. [Offline test](demo/check-lab.mjs) | A browser library replaces an externally editable folder of indexes. The JSON format is specific to this editor. No DeepSeek Harness session integration, remote image API, CLI account or external MCP token. |

The [SleepyZone license](https://github.com/sleepy-zone/sleepy-character-lab/blob/main/LICENSE) is PolyForm Noncommercial. This independent implementation uses the [creator license](LICENSE). No SleepyZone code, templates or sample images are bundled.

## Combine a recorded face, speech and a walk

1. Choose **Face → Track video**. After tracking, **Try expressions** previews a demo. **Replay take** and the Face exports retain the tracked performance. [Offline capture and replay test](demo/check-face-lab.mjs)
2. Choose **Combine with motion and voice**. Generate the body motion in **Motion**. Use **Face and head** to choose the recorded take, the demo or prompt-driven expressions. **Add speech** takes over lip and jaw timing while keeping the selected gaze and brows. All layers start together. A shorter face clip blends back to the body’s expressions. The last body pose holds if the recording lasts longer. [Layering tests](src/performanceMix.test.ts) · [Local motion test](src/performance.test.ts)
3. Preview with **Play**. Adjust **Hair and cloth wind** before exporting. **Animated GLB** omits the audio recording. To send sound with the interactive file, choose **Include recording in Live HTML** explicitly. Keep that file private. [Audio and motion export test](demo/check-lab.mjs) · [Wind check](demo/check-face-lab.mjs)

## Animation and export limits

- Detailed hair uses tapered individual fibers over a base and grouped strands. The roots stay attached as [shared guides](src/strandMotion.test.ts) flex with turns and wind. Each solid fiber has a separate spring for its tip in the editor and live HTML. Animated GLB records guide rotations. Live GLB requires a compatible spring solver. [Hair geometry and GLB tests](src/realHair.test.ts)
- Skin has local variation in pigment, roughness and normals. Eye, lash, brow, jaw and mouth movement accompany expressions. These are digital human models. No real-person likeness or photorealism benchmark is implied. [Skin tests](src/realSkin.test.ts) · [Expression tests](src/realExpressions.test.ts)
- **Animated GLB** bakes clothing motion for the included clips. Select **Performance** for text motion or **Face capture** for a facial take in a viewer that exposes multiple animations and supports animated morph weights. Playback of the recorded samples is independent of a live solver. [Baking tests](src/realCloth.test.ts) · [glTF animation channels](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#animations)
- Direct fitted-human GLBs include a versioned solver profile on the scene and keep the editable Workshop recipe. The portable and Three.js cloth readers use the exported garment node and constraints. [Outfit tests](src/portableFabric.test.ts) · [Adapter test](../core/src/components/studio/workshop.node.test.ts)
- **Live HTML** recomputes the fitted surface after skeletal motion. Open it locally, adjust wind or open a compatible motion GLB. Swept contacts operate on proxy geometry. Narrow folds, fast transitions and unsupported layers can still intersect. Generic viewers need their own solver to respond to new motion. [Fabric guide](FABRIC.md) · [Runtime](demo/live.ts)

## Rebuild the offline distribution

Install dependencies and build as described in the [Workshop README](README.md). For a standalone build keep the `vision` directory with its notices. The optional `motion` directory contains `sprongmotion-14m-v1.gguf`, `sprongmotion.wasm`, `sprongmotion-plain.wasm`, `NOTICE-model.txt`, `NOTICE-runtime.txt` and `LICENSE.txt`. The [build step](demo/labMotion.mjs) embeds these files, including the Apache 2.0 terms and upstream credits, when present. A build without weights disables local text-to-motion. Photo capture and the lab reference detector use the [vision pack](demo/vision.mjs).

After building with both packs and installing Playwright Chromium, run `node demo/check-lab.mjs /path/to/empty-output`. To verify the optional reference path append the path to a locally extracted Iris GLB. The test writes preview images and exports to the selected folder. The sample head is external. [Offline acceptance scenario](demo/check-lab.mjs)
