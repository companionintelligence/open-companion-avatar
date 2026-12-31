# Avatar Workshop

Start with a fitted human, turn photos into a rigged character, design a stylized character in a browser, build a cast on the command line, or use the generator in a Three.js project. The editor runs from a single local HTML file. Its 3D preview needs WebGL 2. The [offline browser test](demo/check.mjs) opens the file with network access blocked and checks editing, mobile layouts, imports and downloads.

## Start creating

Open the compiled `index.html` directly in your browser. Choose a character, drag to rotate it, and try **Motion** and **Expression**. **Face view** brings the camera closer. Use **Save recipe** before closing the page. To continue later, choose **Open** and select that JSON file. [Editor test](demo/check.mjs)

**Humans** opens the portrait picker. Select a face, use **Head** for hair and sculpting, **Details** for makeup and accessories and **Style** for clothing. Select **Families & photo** for the separate capture and creature workflows. **Originals** holds the stylized cast. [Picker renders](demo/portraitProof.mjs) · [Offline controls](demo/check.mjs)

| Start with | Try | Verification |
| --- | --- | --- |
| Photo | [Capture a human](CAPTURE.md) with a front photo, 4–24 numbered views or a short video. Try expressions and swap outfits. Save an editable base or [live cloth](FABRIC.md). | [Capture](src/human.test.ts) · [Face](src/humanFace.test.ts) · [Outfits](src/humanOutfit.test.ts) |
| Humans | Choose among nine presets and six fitted outfits. Try **Wave** and **Walk** in body view and **Talk** in face view. | [Body motion](src/realMotion.test.ts) · [Facial rig](src/realExpressions.test.ts) · [Hair](src/realHair.test.ts) |
| Originals | Choose one of 12 editable designs. Choose **Head** for hairstyle previews. Open **Details** to layer a hair clip with other accessories. | [Originals](src/originals.test.ts) · [Offline controls](demo/check.mjs) |
| Person or elf | **Head** for jaw, eyes, brows, nose, lips, age, face width and facial hair. **Details** for makeup colors, liner, jewelry, nose ring and earrings. **Colors** for skin tones and custom colors. | [Head tests](src/head.test.ts) · [Face dials](src/originals.test.ts) |
| Any biped, including fox, rabbit, bear and robot | Change body proportions and hair. Choose an outfit and finish in **Style**. Try a backpack, crown or headphones in **Packs**, or [make a pack](PACKS.md). | [Body](src/body.test.ts) · [Packs and materials](src/community.test.ts) |
| Any biped using a wheelchair | Enable **Shape → Seated in wheelchair**. Choose **Roll** to preview the push cycle, wheel and caster rotation. | [Chair tests](src/chair.test.ts) |
| Cat, wolf, stag, griffin or dragon | Pick a collar, adjust the coat and try **Greet**. For the griffin or dragon, select **Preview flight** to unfold the wings. | [Creature tests](src/creature.test.ts) · [Editor test](demo/check.mjs) |

Try **Packs → Create an outfit or accessory** on a biped. Use **Open pack or stack** to combine up to eight layers. Adjust visibility or order and choose **Save stack** to share the look with credits. [Outfit sharing test](demo/check.mjs) · [Pack guide](PACKS.md)

These editing and export choices apply to stylized characters. In the [photo workflow](CAPTURE.md), **Open editable photo GLB** restores an original model for redressing. [File checks](demo/check.mjs) Check extreme poses and overlapping accessories for intersections. [Generator tests](src/creator.test.ts) · [Garment deformation](src/body.test.ts) · [Custom panels](src/community.test.ts)

## Character lab

Open **Fit face from photos or video** for a shared multi-view fit, skin and clay inspection, video tracking, and an animated export. See the [photo face guide and validation results](PHOTO-FACES.md) and [offline end-to-end test](demo/check-face-lab.mjs).

Choose a fitted human and open **Character lab**. Use **Profile** for photos, local characters and a static SnapHead reference. Assemble a look in **Assets**, export a sheet in **Cards**, or try “Walk forward then wave with the right hand and smile” in **Motion**. [Guide and comparison with SleepyZone](CHARACTER-LAB.md) · [Offline browser test](demo/check-lab.mjs)

## Add a local voice

Open **Style → Voice & lip sync** and choose up to 60 seconds of speech (24 MiB maximum). Play the audio or scrub the timeline. A local acoustic analysis estimates mouth shapes from vowel resonances, changes in energy and consonant noise. Timing is approximate. It does not transcribe your recording. Use clean speech without music. Remove the voice to restore manual expressions. The voice stays available across design edits during this session. [Speech tests](src/humanVoice.test.ts) · [Offline checks](demo/check-voice.mjs)

**Animated GLB** and **Live GLB** include a timed **Voice** animation when audio is attached. Recipes exclude the voice. Only **Live HTML** with the sound checkbox selected contains the recording. Keep that file private unless you have permission to share the recording. [Playback and privacy checks](demo/check-voice.mjs)

## Pick an output

| File | What travels with it | Verification |
| --- | --- | --- |
| Recipe JSON | Versioned design settings and the ordered packs, including their visibility and credits. Preview settings and the VRM author and permissions stay out of the recipe. | [Recipe tests](src/creator.test.ts) · [Pack round trip](demo/check.mjs) |
| Rigged GLB | Skinned rest pose with the recipe in the glTF scene extras. A standing biped starts in a T-pose. A seated biped keeps its chair. | [Body tests](src/body.test.ts) · [Chair tests](src/chair.test.ts) · [Export tests](src/creator.test.ts) |
| Animated GLB | Idle, Wave, Walk and Talk. Seated characters replace Walk with Roll. The griffin and dragon add Fly. The creature greeting clip is called Wave. Talk is a silent mouth loop. | [Biped](src/creator.test.ts) · [Seated](src/chair.test.ts) · [Creature](src/creature.test.ts) · [Downloads](demo/check.mjs) |
| Live GLB | Detailed humans carry [compact fabric playback](src/portablePlayback.test.ts) and a live cloth rig. Compatible viewers can drive hair and stylized hems with springs. | [Hair and clothing](PHYSICS.md) · [Reopened rig](src/cloth.node.test.ts) |
| Live HTML | On a biped with clothing motion enabled, a self-contained browser file that responds to wind and compatible animation changes. | [Live playback](demo/check-voice.mjs) · [Solver](FABRIC.md) |
| Record cloth to GLB | On a biped, records one action with cloth at the current settings. Uses Voice when attached and Idle for a rest pose. Choose this for ordinary viewers with animated morph support. | [Recording and reload tests](src/recordFabric.test.ts) |
| VRM 1.0 | Standing bipeds only. T-pose, humanoid bone map, expression bindings, public creator name and permissions. Use GLB for seated or four-legged characters. | [Export checks](demo/check.mjs) · [VRM writer](src/vrm.ts) |
| Transparent PNG | A still of the current angle and pose. Keep any pack credits with the image. | [Image check](demo/check.mjs) |

**Detailed humans.** These use [CC0 MakeHuman assets](real/SOURCES.md). The [strand guides](src/strandMotion.test.ts) flex with turns and wind. The fitted outfit responds to motion in the live HTML. Animated GLB carries sampled cloth motion for the included clips. [Cloth regression checks](src/realCloth.test.ts) · [Skin checks](src/realSkin.test.ts) **Talk** is a silent example. Add a recording to drive the mouth with your own timing. [Groom checks](src/realHair.test.ts) · [Face and voice tests](src/realExpressions.test.ts) · [Offline voice test](demo/check-voice.mjs)

The [face texture tests](src/portraitBake.test.ts) check how the creator aligns small details between photographs and stores a lossless PNG skin patch. Older WebP patches remain readable. A recipe can contain recognizable facial detail. Treat it like a portrait when sharing. The [hair tests](src/realHair.test.ts) cover tapering tips and scalp coverage under curls.

Orbit a detailed human to inspect [face lighting](src/portraitLight.test.ts), [age-dependent skin relief](src/realSkinAge.test.ts) and [soft shadows around facial features](src/realSkinVisibility.test.ts). [Individual fibres](src/strandFlex.test.ts) bend from pinned roots under head motion and wind. Shared guides move the whole lock. The preview adds [skin diffusion](src/realSkinScatter.test.ts) to the material maps. GLB viewers supply their own lighting and shaders.

For a detailed human choose **Live GLB** to keep the [cloth solver data and up to eight recorded garment shapes](src/portablePlayback.test.ts) together. Choose **Animated GLB** for [higher detail in recorded folds](src/realCloth.test.ts). A viewer that supports animated morph weights plays the saved folds. New forces need a compatible solver.

To share a different motion, open **Live HTML** locally, choose **Open motion GLB**, select a compatible take up to 60 seconds and set Wind. **Record motion GLB** saves that take with cloth. **Save GLB** keeps the original set. The [offline round trip](demo/check-face-lab.mjs) checks the imported expression and cloth channels together.

For a still pose with moving clothing, export **Live HTML**, open it locally, pause and enable **Live physics on pause**. Change the wind or use **Open motion GLB** to try another compatible take. The [offline check](demo/check-face-lab.mjs) exercises reimport and paused motion. The [attachment tests](src/portableFabric.test.ts) check that simulated fabric stays attached across outfits.

**Stylized hair and clothing.** Set garment motion on a biped to move the lower edge of its top. [Hem tests](src/cloth.node.test.ts) Short hair, curls, bobs, crests, braids, puffs, quiffs, locs and waves have moving guides. Set **Hair motion** to zero to omit them. Animated GLB bakes the movement into each clip. Live GLB, Rigged GLB and VRM carry `VRMC_springBone` metadata for compatible runtimes. A viewer that ignores the extension will need its own solver to respond to new motion. The head wrap stays rigid. [Hair tests](src/hair.test.ts) · [GLB writer](src/index.ts) · [Spring export](src/hairExport.ts)

**VRM permissions.** The default is **Only me**. Both **Everyone** options allow modification and redistribution. Only the commercial option sets `commercialUsage` to `corporation`. The choice applies to one export. Check rights to imported parts separately. [Permissions tests](src/creator.test.ts) · [Pack credits](PACKS.md#apply-save-and-share)

## Build and verify

Use Node 22.12+ or 24 with pnpm 10. Initial installation needs a package cache or registry access. Run the following in a standalone copy of this directory.

```sh
pnpm install
pnpm test
pnpm build
```

From the workspace root with dependencies installed, run `pnpm --filter @ci-avatar/creator build`. For automatic person detection include the optional [local vision files](CAPTURE.md#build-options). The [build script](demo/build.mjs) writes `dist/index.html` and `dist/creator.mjs`. To run the [offline regression](demo/check.mjs) with Playwright Chromium installed, use `node demo/check.mjs` and `node demo/check-voice.mjs` in this directory. Set `WORKSHOP_CAPTURES` to a local folder to save screenshots.

### Measure exported human motion

Export **Animated GLB** for each unchanged human, naming the files after the picker entries, e.g. `Leila.glb` and `Malik.glb`. After `pnpm build`, run `node demo/verify-portraits.mjs /path/to/People`. The [playback check](demo/verify-portraits.mjs) loads the files independently of the editor. It skips texture decoding, checks the embedded recipes and samples the animated shoe surfaces, wrists and speech shapes at 60 Hz. Its support error is the absolute distance from the floor to the lowest point on either shoe. Use [the motion tests](src/realMotion.test.ts) for support travel, wave direction and clip seams.

### Generate a cast without a browser

After building, give each run a new output directory. The [batch tool](demo/batch.mjs) writes the license, an editable recipe and an animated GLB for each of eleven families. The second command varies the characters with a seed. [Seed and animation tests](src/creator.test.ts)

```sh
node demo/batch.mjs --out starters
node demo/batch.mjs --out travelers --seed garden-17
```

The [matrix check](demo/batch.mjs) generates 80 designs. It covers four outfit or collar choices for each of eleven families, then adds a head wrap, braids, a seated variant and three packs per biped family. The optional validator runs as Node code. Point it at a trusted local installation of Khronos `gltf-validator` 2.0.0-dev.3.10. A validation error or warning stops the run. The browser adds a woven texture. The Node path preserves material parameters without that image. [Material tests](src/community.test.ts) · [Node GLB tests](src/creator.test.ts)

```sh
node demo/batch.mjs --out checks --matrix --validator /path/to/gltf-validator/index.js
```

## Use the generator

For a detailed character in a browser, import `people`, `createAvatar` and `readyAvatar`. Call `const model = createAvatar(people[0].recipe)` and `await readyAvatar(model)` before your first render. The [portrait renderer](demo/portraitProof.mjs) shows how to frame the actual eye positions. The detailed models use browser image decoding and canvas textures. The Node batch examples cover stylized characters.

The ESM build imports Three.js from the host. With a browser bundler, Three.js 0.182 and an existing scene, renderer and camera, try this example. [Animation and cleanup tests](src/creator.test.ts)

```js
import { createAvatar, poseAvatar, randomRecipe, disposeAvatar } from './dist/creator.mjs'

const design = randomRecipe('rabbit', 'garden-17')
const model = createAvatar({ ...design, hair: 'braids', outfit: 'hoodie' })
scene.add(model)
renderer.setAnimationLoop(ms => {
  poseAvatar(model, ms / 1000, 'wave', 'smile')
  renderer.render(scene, camera)
})

// When removing this character, stop its loop and call disposeAvatar(model).
```

TypeScript workspaces can import `@ci-avatar/creator` from source and `exportVrm` from `@ci-avatar/creator/vrm`. This package is private to prevent accidental registry publication. Use `starter(family)` for gallery defaults. Store the complete recipe and generator version for reproducible designs. Validate incoming JSON with `isRecipe`. Version 1 retains the original required fields, including seven six-digit sRGB colors and five integer proportions from −100 to 100. New fields are optional. See [types](src/types.ts), [recipe tests](src/creator.test.ts) and [compatibility checks](src/community.test.ts).

For file output in a browser, call `await exportGlb(recipe)` for rest, `await exportGlb(recipe, true)` for baked motion, `await exportGlb(recipe, 'live')` for live motion, or `await exportVrm(recipe, author, 'personal')` for a standing biped. All return binary data as an `ArrayBuffer`. The [batch tool](demo/batch.mjs) shows the Node FileReader adapter. [Binary round-trip tests](src/creator.test.ts)

### Extend a family

Add identifiers in [types.ts](src/types.ts) and starter settings in [recipes.ts](src/recipes.ts). Choose the appropriate skeleton in [bodyRig.ts](src/bodyRig.ts) or [creature.ts](src/creature.ts). Check [body](src/body.test.ts), [face](src/head.test.ts), [motion](src/creator.test.ts) and [creature](src/creature.test.ts) tests. Inspect the exported model from the front, side and rear. For accessories or layered garments, start with the [pack guide](PACKS.md).

## License

The generator, demo and original starter designs in this directory use the [MIT License](LICENSE). The [offline bundle](demo/bundle.mjs) embeds the generator and Three.js notices. Keep those notices when distributing it. Builds with automatic person detection also include MediaPipe and its Apache 2.0 notices. [Vision bundle](demo/vision.mjs) The [optional motion pack](demo/labMotion.mjs) embeds the Apache 2.0 notices for the SprongMotion runtime and model. Host programs and separately supplied assets can have their own terms.
