# Live cloth in external projects

The browser tests cover [plain WebGL 2](../scripts/test-portable-cloth.mjs), [PlayCanvas](../scripts/test-playcanvas-cloth.mjs) and [Babylon.js and Three.js](../scripts/test-engine-cloth.mjs). The [Godot test](../scripts/verify-godot-cloth.gd) and [Unity test](../scripts/VerifyUnityCloth.cs) cover the corresponding native integrations. Each host needs a simulation step to respond to new poses. A recorded GLB carries the original garment motion for viewers that only play the animation.

## Offline browser examples

For a standalone page, enable cloth and choose **Download live HTML** in Motion or Outfit. Open the downloaded file in a WebGL 2 browser. It includes the avatar, its motion, and the solver. Change Motion or Breeze to test new forces. The page renders skeletal animation with cloth self-collision. It omits facial morphs. The [offline Studio scenario](../tests/scenarios/avatar-studio.spec.ts) opens the page with the browser disconnected. The [embedding tests](../packages/core/src/components/studio/standaloneCloth.node.test.ts) check the GLB stays binary data, including when it contains HTML-like text.

For the separate developer example, unzip the folder and open `index.html` in a WebGL 2 browser. Keep `demo.js` beside it. The [plain WebGL scene](../scripts/portable-cloth/demo.mjs), [PlayCanvas scene](../scripts/playcanvas-cloth/demo.mjs), [Babylon.js scene](../scripts/engine-cloth/babylon.mjs) and [Three.js scene](../scripts/engine-cloth/demo.mjs) create two opposite pivot turns after import. The tests above open these files directly with network access disabled.

- Choose **Turn left** or **Turn right** and use **Back** to watch the garment from behind. The [WebGL 2](../scripts/test-portable-cloth.mjs) and [PlayCanvas](../scripts/test-playcanvas-cloth.mjs) examples can start with a fitted Workshop export.
- Choose **Hold pose** and change **Breeze** to isolate the wind. Set **Fabric** to **Off** for ordinary skeletal deformation.
- Choose **Open a local GLB** to try an original Studio file up to 96 MiB. Use an export with version 1 cloth constraints and its original mesh order.

The [PlayCanvas component](../packages/core/studio-assets/CompanionClothPlayCanvas.mjs), [Babylon.js component](../packages/core/studio-assets/CompanionClothBabylon.mjs) and [Three.js solver](../packages/core/src/components/studio/cloth.ts) use the animated surface to constrain fitted garments and moving body capsules for the cape. The PlayCanvas and Babylon.js integrations still omit cloth self-collision. Inspect fast turns and contact poses for clipping. Use only one simulation per avatar.

## Cloth self-collision

For playback in a third-party GLB viewer, use a [recorded take](../packages/core/src/components/studio/bakeCloth.ts). Choose a viewer that supports skinned meshes and animated morph weights. The [export and playback test](../packages/core/src/components/studio/assemble.node.test.ts) checks that the garment shapes interpolate with the recorded action. Changing the action or wind requires a new recording or a host running the solver.

In Studio, choose **Download compact GLB** for a generated take, **Record compact GLB** for imported motion, or **Download compact face and cloth GLB** after recording a face on a scan. Each garment gets up to eight recorded shapes. The [playback test](../packages/core/src/components/studio/liveCloth.node.test.ts) reopens that file in a standard animation mixer, then switches to the embedded panel constraints for new motion. Compact recordings omit the spring extension so a viewer cannot apply spring motion on top of the folds. Choose **Download live GLB** for spring-bone support or **Download animated GLB** for a more detailed recording. The [browser tests](../tests/scenarios/avatar-studio.spec.ts) cover generated performances and scans.

For detailed humans, **Live GLB** includes a [compact animation for each clip](../packages/creator/src/portablePlayback.test.ts). Up to eight garment shapes store both position and normal changes. A host running the solver should suppress the garment weight channels while keeping face weights. The [portable test](../packages/core/src/components/studio/workshop.node.test.ts) covers the live runtime. For a viewer with only standard animation support, use **Record motion GLB** in an exported Character lab page to [save another motion and wind setting](../packages/creator/demo/check-face-lab.mjs).

[Studio preview and the Three.js integration](../packages/core/src/components/studio/cloth.ts), recorded takes and [the portable module](../packages/core/studio-assets/CompanionClothPortable.mjs) use the same contact solver. It checks moving vertices against triangles and moving edges against other edges, both within a garment and between garments. Direct neighbours and welded seam duplicates are excluded. Pinned vertices follow the animated skeleton. The [regression tests](../packages/core/src/components/studio/selfCollision.node.test.ts) include a connected fold, edges crossing between frames, a parallel slide, a moving triangle crossed twice in one step and a shirt edge pushed away from pinned trousers in a baked clip.

In the [version 1 solver data](../packages/core/src/components/studio/clothData.ts), each panel can specify `selfCollisionDistance` from 0 to 0.02 metres. Zero excludes that garment from surface contacts. The defaults are 0.008 metres for a cape and 0.004 for fitted garments, including older exports that omit this field. The solver averages the distances of two contacting panels. Use the same garment mesh and vertex order when loading a saved profile.

Hosts that run the [GLB spring extension](../packages/core/src/components/studio/springRig.ts) have a separate approximation. The `VRMC_springBone` export attaches moving capsule colliders to garment strips. Later strips can yield to earlier strips on the same garment. The [spring test](../packages/core/src/components/studio/springRig.node.test.ts) checks the cape, shirt and trousers in a compatible runtime. When using the portable or Three.js cloth solver, leave the spring extension inactive to avoid applying both simulations.

The [garment builder](../packages/core/src/components/studio/clothData.ts) uses the cape's original grid and a coarser mesh for fitted clothes. Fine render details, tightly tangled layers and abrupt movements can still clip. Body constraints can push layers back together. Contact search has a per-step work limit. In the portable module, check `panel.collision?.limited` after an update to see whether the search reached that limit.

Run the [benchmark](../scripts/benchmark-cloth.mjs) with your own exports to compare the same animated poses with and without contacts. Each garment reports its edge corrections, crossings, contacts with other garments and steps that reached the work limit. A contact between two garments appears in both rows. Timings include cloth and normal updates and exclude animation sampling, rendering and file loading.

```sh
node scripts/benchmark-cloth.mjs full-turn-live.glb Run.glb
```

## Hair on 360° scans

When a scan has [strand geometry](../packages/core/src/components/studio/scanHairStrands.node.test.ts), Studio groups similar paths under up to 56 moving guides. Roots keep their original skin weights. Head motion, gravity and breeze bend the guides, with a local scalp limit to reduce inward motion. This approximates clumps of hair. It does not measure individual fibres or check collisions between every strand. The [guide tests](../packages/core/src/components/studio/hairDynamics.node.test.ts) cover attachment, movement, reset and export.

A recorded take carries ordinary joint rotations for playback. A live GLB lists the guides in `VRMC_springBone` for hosts that implement the extension. Other viewers can display the rigged strands with the head. Use a single solver for the guides. Companion replaces the recorded guide tracks when switching to live simulation. The [portable check](../scripts/portable-cloth/check.mjs) and [WebGL 2 renderer](../scripts/portable-cloth/renderer.mjs) show how to apply a replacement pose without changing your input matrices.

The [individual fibre solver](../packages/creator/src/strandFlex.test.ts) runs on detailed Workshop hair in the creator and the [portable WebGL viewer](../scripts/portable-cloth/strandSync.test.mjs). Custom renderers can read the updated local positions from `cloth.strands` by node index before applying skinning. A change in `version` means the buffer needs uploading.

## A renderer of your own

Copy [CompanionClothPortable.mjs](../packages/core/studio-assets/CompanionClothPortable.mjs) into a JavaScript project. The [Node test](../scripts/test-portable-cloth.mjs) runs the solver without a browser, rendering library or package install. The [offline WebGL 2 example](../scripts/portable-cloth/demo.mjs) shows how to connect a renderer. Both start with a local Studio GLB containing version 1 cloth constraints.

```js
import { readStudioGLB, createCloth, createPose } from './CompanionClothPortable.mjs'

const model = readStudioGLB(await file.arrayBuffer())
const cloth = createCloth(model)
const pose = createPose(model)
cloth.setFabric('Silk')
cloth.setBreeze(75)

function frame(seconds, deltaSeconds) {
  const world = pose.sample(model.clips[0], seconds)
  const panels = cloth.update(deltaSeconds, world)
  // For each panel, upload positions and normals into the mesh at panel.node.
  // Use the pose with live hair guides when computing skinning matrices.
  return { panels, skinPose: cloth.animatedWorld ?? world, morphs: pose.morphs }
}
```

To author a replacement track, take local translation values from the rest pose. Use `pose.sample(shift, seconds)` in the loop above. A rotation track uses four components per key in XYZW order, as in the [turn example](../scripts/portable-cloth/demo.mjs).

```js
pose.sample()
const node = model.nodeIndex.get('Hips')
const [x, y, z] = pose.local[node].translation
const shift = { channels: [{
  node, path: 'translation', times: [0, 0.4, 0.8],
  values: [x, y, z, x + 0.36, y, z, x, y, z]
}] }
cloth.reset()
```

If your engine already animates the rig, skip `createPose` and pass your current world transforms to `cloth.update`. Supply a flat array of column-major 4×4 matrices with 16 values for each original glTF node in index order. Use the file's coordinates in metres with positive Y up. The [motion test](../scripts/portable-cloth/check.mjs) compares new left and right motion tracks, changes wind without changing the motion, drives a pose directly from world matrices and checks that pinned seams stay fixed.

The [renderer](../scripts/portable-cloth/renderer.mjs) uses each panel's numeric `node` index to identify its mesh. Stream the returned `positions` and `normals` as complete bind-space buffers before skinning. The solver overwrites these arrays each update. Copy frames you need to keep. Call `cloth.reset()` after seeking, teleporting or switching clips. Disable recorded `Cloth_*` targets and cloth spring updates if you load the original GLB with a separate importer. The [reader](../packages/core/studio-assets/CompanionClothPortable.mjs) removes those overrides from its parsed document and leaves the input bytes intact.

The reader supports the Studio subset of binary glTF with embedded PNG or JPEG images, skinned triangles and linear or stepped bone tracks. The WebGL example combines [vertex colours](../scripts/portable-cloth/browser.mjs) with base colour, normal and metallic-roughness maps. Lighting is simplified. To play [recorded expressions](../scripts/portable-cloth/test-shapes.mjs), upload each entry in `pose.morphs` by node before skinning. The [pose checks](../scripts/portable-cloth/check.mjs) cover interpolation and restoring face weights when switching clips. The solver limits catch-up to four steps per frame at 60 Hz. Check contact poses and fast moves for clipping. The [GPU test](../scripts/portable-cloth/browser.mjs) checks the updated position and normal buffers and visible pixels.

### Reproduce the portable tests

Use your own Studio exports for these filenames. The first command uses Node alone. Add `--full-take` to check pinning, normals and peak offsets at 60 Hz throughout each clip up to three minutes. For the remaining commands, install the repository dependencies, Playwright Chromium, `zip` and `unzip`. The [builder](../scripts/build-portable-cloth.mjs) needs a cape export for the initial example. The [test](../scripts/test-portable-cloth.mjs) compares the ZIP to the files it runs, checks malformed inputs and exercises the offline controls.

```sh
node scripts/portable-cloth/test-shapes.mjs full-turn-live.glb
node scripts/test-portable-cloth.mjs --cpu-only Steps.glb full-turn-live.glb full-turn-baked.glb light7.glb
WORK=$(mktemp -d)
node scripts/build-portable-cloth.mjs --glb full-turn-live.glb \
  --example "$WORK/demo" --zip "$WORK/Portable-live-cloth.zip"
node scripts/test-portable-cloth.mjs --example "$WORK/demo" \
  --zip "$WORK/Portable-live-cloth.zip" --screenshots "$WORK" \
  Steps.glb full-turn-live.glb full-turn-baked.glb light7.glb
```

## PlayCanvas

Copy [CompanionClothPlayCanvas.mjs](../packages/core/studio-assets/CompanionClothPlayCanvas.mjs) into a project with the `playcanvas` package installed. The [example](../scripts/playcanvas-cloth/demo.mjs) uses PlayCanvas 2.25.0 with its render component and GLB container loader. Pass a local File, ArrayBuffer or Uint8Array to the importer.

```js
import { loadStudioAvatar, jointTrack } from './CompanionClothPlayCanvas.mjs'

const avatar = await loadStudioAvatar(app, file, { autoplay: false })
avatar.setBreeze(60)
const hips = avatar.root.findByName('Hips').getLocalPosition()
const shift = jointTrack(avatar.root, 'Shift', 'Hips', 'localPosition',
  [0, 0.4, 0.8],
  [hips.x, hips.y, hips.z, hips.x + 0.2, hips.y, hips.z, hips.x, hips.y, hips.z])
avatar.play(shift)
```

The [native track test](../scripts/playcanvas-cloth/check.mjs) creates new translation tracks after import. The example creates rotation tracks using local XYZW quaternions. Pass a compatible PlayCanvas AnimTrack to `avatar.play(track)` or select the first imported take with `avatar.play(avatar.tracks[0])`. The controller restores unkeyed bones to their original pose when switching tracks. A clip for another skeleton needs retargeting.

For an existing animation controller, use `autoplay: false` and animate the bones under `avatar.root` directly. The [component](../packages/core/studio-assets/CompanionClothPlayCanvas.mjs) reads bone poses on the app's update event. If your project uses a manual clock, also set `autoUpdate: false` and call `avatar.update(seconds)` after posing the skeleton. Use `avatar.reset()` after a seek, and `avatar.dispose()` when removing the character.

### Reproduce the PlayCanvas test

With repository dependencies, Playwright Chromium, `zip` and `unzip` available, run the following from the repository root. Skip the optional npm install if PlayCanvas is already available and set `PC` to its `node_modules` directory. The [builder](../scripts/build-playcanvas-cloth.mjs) embeds a cape example in the offline HTML. Use your own Studio files in place of the fixture names. Check asset terms before sharing.

```sh
WORK=$(mktemp -d)
npm install --prefix "$WORK/pc" --ignore-scripts --no-audit --no-fund playcanvas@2.25.0
PC="$WORK/pc/node_modules"
node scripts/build-playcanvas-cloth.mjs --playcanvas "$PC" --glb full-turn-live.glb \
  --example "$WORK/demo" --zip "$WORK/PlayCanvas-live-cloth.zip"
node scripts/test-playcanvas-cloth.mjs --playcanvas "$PC" --example "$WORK/demo" \
  --zip "$WORK/PlayCanvas-live-cloth.zip" --screenshots "$WORK" \
  Fingers.glb full-turn-live.glb full-turn-baked.glb
```

The [runner](../scripts/test-playcanvas-cloth.mjs) compares the ZIP's bytes with the tested folder, checks offline playback and loads a local replacement. The [WebGL 2 checks](../scripts/playcanvas-cloth/check.mjs) read each garment's uploaded vertex buffer and measure changes in bind space. They require more than 0.1 mm of response to both opposite hip motions and a wind change, with fixed vertices staying within 0.01 mm. They also check rejection of external files, removal of recorded garment shapes, preservation of facial targets and asset cleanup. Supply an additional static export to exercise direct bone edits and the app's automatic update callback.

## Babylon.js

Copy [CompanionClothBabylon.mjs](../packages/core/studio-assets/CompanionClothBabylon.mjs) into your project with `@babylonjs/core` and `@babylonjs/loaders` installed. The [tested example](../scripts/engine-cloth/babylon.mjs) uses 8.56.2 and a right-handed scene. Give the module a local File, ArrayBuffer or Uint8Array.

```js
import { loadStudioAvatar } from './CompanionClothBabylon.mjs'

const avatar = await loadStudioAvatar(scene, file)
avatar.setFabric('Silk')
avatar.setBreeze(65)
```

The first imported action starts automatically when present. For a replacement, target the corresponding nodes in `avatar.container.transformNodes` with a Babylon.js AnimationGroup, then call `avatar.play(group)`. The [example](../scripts/engine-cloth/babylon.mjs) creates a rotation track on Hips. The [replacement test](../scripts/engine-cloth/check.mjs) builds translation tracks. Retarget animations from other skeletons before applying them.

The component advances cloth before each render. For a custom clock pass `{ autoUpdate: false, autoplay: false }` as the third argument and call `avatar.update(seconds)` after setting the pose. Call `avatar.reset()` after a seek and `avatar.dispose()` to remove the avatar and the render observer. Your project owns any additional groups it creates. See the [component lifecycle](../packages/core/studio-assets/CompanionClothBabylon.mjs) and [disposal check](../scripts/engine-cloth/check.mjs).

## Three.js

Copy [CompanionCloth.mjs](../packages/core/studio-assets/CompanionCloth.mjs) into a project with Three.js installed. The [tested example](../scripts/engine-cloth/demo.mjs) uses r182. Register the plugin on a dedicated GLTFLoader before parsing an original Studio GLB.

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { CompanionClothPlugin } from './CompanionCloth.mjs'

const loader = new GLTFLoader().register(CompanionClothPlugin)
const gltf = await loader.parseAsync(await file.arrayBuffer(), '')
scene.add(gltf.scene)
const mixer = gltf.cloth.createMixer()
if (gltf.animations.length) mixer.clipAction(gltf.animations[0]).play()
```

Call `mixer.update(deltaSeconds)` once per frame before rendering. To switch clips, call `mixer.stopAllAction()`, `gltf.cloth.reset()` and `mixer.clipAction(clip).reset().play()`. The [plugin](../scripts/engine-cloth/plugin.mjs) advances the solver after animation and clears cloth history at loop boundaries. If you already have a mixer, skip `createMixer()` and call `gltf.cloth.update(deltaSeconds)` yourself after the mixer. Call `gltf.cloth.dispose()` before releasing your original model resources. The [integration test](../scripts/engine-cloth/check.mjs) checks that disposal restores the original clips.

## Reproduce the browser checks

The [build script](../scripts/build-engine-cloth.mjs) compiles the Three.js plugin from the same solver as Studio. Run `node scripts/build-engine-cloth.mjs` after changing that solver. The `--check` flag verifies the distributed module. The [Babylon.js component](../packages/core/studio-assets/CompanionClothBabylon.mjs) is self-contained apart from Babylon.js.

With the repository dependencies and Playwright Chromium installed, run the following from the repository root. The npm command prepares optional Babylon.js dependencies outside the project. Skip it if you already have the two packages and set `BJS` to their `node_modules` directory. The example builder embeds the selected avatar in its HTML. Check the asset's terms before sharing.

```sh
WORK=$(mktemp -d)
npm install --prefix "$WORK/babylon" --ignore-scripts --no-audit --no-fund \
  @babylonjs/core@8.56.2 @babylonjs/loaders@8.56.2
BJS="$WORK/babylon/node_modules"

node scripts/build-engine-cloth.mjs --check --example "$WORK/three-demo" --glb full-turn-live.glb
node scripts/build-engine-cloth.mjs --check --babylon "$BJS" \
  --example "$WORK/babylon-demo" --glb full-turn-live.glb
node scripts/test-engine-cloth.mjs --babylon "$BJS" \
  --threeDemo "$WORK/three-demo" --babylonDemo "$WORK/babylon-demo" \
  Compound-fixed.glb full-turn-live.glb full-turn-baked.glb
```

Use your own animated Studio GLBs in place of those fixture names. The [checks](../scripts/engine-cloth/check.mjs) require at least two garments, compare opposite hip movements in bind space and verify a response to wind. The example expects a cape for the initial rear view. The [browser runner](../scripts/test-engine-cloth.mjs) also checks rendered output, action switching, mobile width, reopening the sample, rejection of invalid inputs and the absence of HTTP requests.

To check a fitted Workshop export, set `BJS` and `PC` to the local Babylon.js and PlayCanvas `node_modules` directories from the examples above. The [offline browser test](../scripts/test-fitted-cloth.mjs) checks motion in Three.js, Babylon.js and PlayCanvas. The [attachment tests](../packages/creator/src/portableFabric.test.ts) also exercise the nine fitted character presets across six clothing designs. The [skin matrix checks](../scripts/portable-cloth/check.test.mjs) account for the height chosen in Workshop.

```sh
pnpm --filter @ci-avatar/creator check:face
node scripts/test-fitted-cloth.mjs --babylon "$BJS" --playcanvas "$PC" packages/creator/dist/proof/Animated-face.glb
```

## Godot 4

The [Godot integration test](../scripts/verify-godot-cloth.gd) runs an exported action and two new actions on the same avatar. It uses the [single-file GDScript component](../packages/core/studio-assets/CompanionCloth.gd) and Godot's built-in GLTFDocument and AnimationPlayer. You can run it entirely within a Godot project.

### Use a Studio GLB in a project

1. Export with a fabric enabled. Use a local, self-contained Studio GLB with version 1 solver data, up to 96 MiB. Both portable and recorded exports work in the [integration test](../scripts/verify-godot-cloth.gd).
2. Copy [CompanionCloth.gd](../packages/core/studio-assets/CompanionCloth.gd) into your project. The tested editor is Godot 4.5.1. Make a copy of the GLB named `Character.avatar` in the project root. Keep its bytes unchanged. The suffix lets the component read the original data directly.
3. Attach the script to a Node3D named `Avatar`. Set **Source** to `res://Character.avatar`. Add a camera and lighting, then run the scene. To include this raw file in a game export, add `*.avatar` to the export preset's non-resource file filters.
4. Toggle **Simulate** to compare the deformation with ordinary skinning. Set **Breeze** between 0 and 100 or choose −1 for the saved wind. For a runnable example with a follow camera and a second action, use the [test runner](../scripts/test-godot-cloth.py) below, open the resulting folder's `project.godot` and press **F5**.

To load a different local file at runtime, use the component after it enters the tree.

```gdscript
var avatar := $Avatar as CompanionCloth
if avatar.load_avatar("user://MyCharacter.glb") != OK:
    push_error(avatar.last_error)
```

### Assign a different animation

The [example script](../scripts/godot-cloth-example/Demo.gd) builds a pivot turn by binding a track to the loaded skeleton's Hips bone. Select **Godot pivot turn** in the sample. For an existing AnimationLibrary bound to the same skeleton and rest pose, use the component's player.

```gdscript
func play_walk(avatar: CompanionCloth, library: AnimationLibrary) -> void:
    avatar.player.stop()
    avatar.skeleton.reset_bone_poses()
    avatar.player.add_animation_library(&"moves", library)
    avatar.player.play(&"moves/Walk")
    avatar.player.advance(0)
    avatar.reset_cloth()
```

Call `add_animation_library` once per library. Use `reset_cloth()` after teleporting or seeking. The [component](../packages/core/studio-assets/CompanionCloth.gd) reads the final bone poses at process priority 100. Run custom pose changes before that point. Clips for a different rig need retargeting.

The component reads the exported pins, stretch and bend constraints, fabric settings and body capsules. Fitted garments have bounded movement against the animated surface. The cape also collides with the moving body capsules. This is a CPU solver with dynamic mesh updates. It skips the recorded garment shapes and optional secondary spring simulation during import. It has no cloth self-collision. Inspect fast turns and contact poses for clipping. Use trusted Studio exports with their original vertex order. The [test](../scripts/verify-godot-cloth.gd) checks fixed pins, displacement bounds, restored rest positions, facial shapes when present and rejection of linked resources.

### Reproduce the Godot test

Run the [test harness](../scripts/test-godot-cloth.py) with one or more animated GLBs. It uses a disposable project. The optional `--example-dir` must be a new folder and uses the first GLB. Omit `--render` for a headless run. Rendered verification requires a working OpenGL display and checks the renderer's actual vertex buffers.

```sh
python3 scripts/test-godot-cloth.py --godot /path/to/godot \
  --render --example-dir "$HOME/Downloads/GodotCloth" \
  Timed-action.glb full-turn-live.glb full-turn-baked.glb
```

The [replacement test](../scripts/verify-godot-cloth.gd) plays opposite hip translations and compares deformed vertices in bind space, excluding rigid motion. Each garment must respond by more than 0.1 mm and fixed vertices must stay within 0.01 mm. The sample project includes a copy of the selected avatar. Check its permissions before sharing.

## Unity 6

Use a Studio GLB with a fabric enabled. Pick a file with an embedded movement if you want the avatar to start moving as soon as you press Play. The [Unity importer](../packages/core/studio-assets/CompanionClothImporter.cs) converts the embedded cloth settings to editable Unity Cloth components. The generated prefab uses Unity's own animation and physics systems. [Play Mode verification](../scripts/VerifyUnityCloth.cs) checks a saved prefab with both the exported action and new clips.

### Import a GLB

1. Open a Unity 6 project with the built-in Animation, Cloth, Physics and JSON Serialize modules enabled. The test version is 6000.7.1f1.
2. Put [CompanionClothImporter.cs](../packages/core/studio-assets/CompanionClothImporter.cs) in the project's `Assets/Editor/` directory. Create that directory if needed. Wait for Unity to compile the editor scripts.
3. Choose **Assets → Import Companion GLB with cloth...** and open the local GLB. The importer adds an instance to the scene and creates a folder under `Assets` with `Avatar.prefab`, materials, textures, skinned meshes and any animation assets.
4. Select the avatar in the Hierarchy and press **F** in the Scene view to frame it. Press **Play**. Select a garment and inspect its **Cloth** component to tune stiffness, damping, acceleration, collision capsules or the painted motion limits.

For a prepared `.unitypackage`, use **Assets → Import Package → Custom Package...**, then drag `Avatar.prefab` into a scene. The [package check](../scripts/test-unity-cloth.py) verifies the prefab, animation, controller and image files and rejects scripts and DLLs. The importer is only needed when converting a GLB.

### Change the movement

In the generated folder, open `Motion.controller` and select its starting state. Set **Motion** to a different clip bound to the same Transform paths and rest pose. Press Play from the beginning. To keep the first controller intact, assign an Animator Override Controller to the instance and override its clip instead. For a static avatar, add an Animator and a compatible controller first.

The [importer](../packages/core/studio-assets/CompanionClothImporter.cs) preserves the skeleton and facial shapes, skips recorded `Cloth_*` morphs, and assigns garment movement limits from particle mobility and scan border pins. It sizes body capsules against the attachment vertices. The [replacement-clip test](../scripts/VerifyUnityCloth.cs) compares the movement of free vertices relative to fixed garment pins, excluding the motion of the character as a whole.

### Scope

- Use a self-contained Studio GLB up to 96 MiB with version 1 cloth settings and solver data. All inputs are local. The importer rejects linked buffers and images. Unity itself needs a working editor installation and license.
- The [fitted-human test](../scripts/VerifyUnityCloth.cs) checks a single combined garment, sparse jaw deltas, animated face weights, rigid attachments and vertex colours. Unity's standard materials use a mean tint for untextured strands. The original per-vertex colours remain on the mesh for custom shaders.
- The [importer](../packages/core/studio-assets/CompanionClothImporter.cs) sets up continuous capsule contacts and selects separated particles for [Unity self-collision](https://docs.unity.com/en-us/engine/6000.3/script-reference/unityengine/cloth/setselfandintercollisionindices). Thin surfaces can still cross between samples. Inspect cuffs and hems after replacing a clip.
- This is a Studio-specific conversion. It supports indexed triangle meshes, [unindexed triangle accessories](../packages/core/src/components/studio/workshop.node.test.ts), embedded PNG or JPEG base colours and linear skeletal and facial animation. It uses a Generic rig. Clips from an unrelated skeleton need retargeting. Recheck materials when changing render pipelines.
- Cloth motion depends on the host solver. Check cuffs, collars and fast turns on each new movement. Dense scans can be expensive. A plain GLB viewer needs support for the file's physics extension to simulate new motion. A recorded take carries the cloth movement for that take.
- For Blender's separate native import path, install [companion_cloth.py](../packages/core/studio-assets/companion_cloth.py) and use **File → Import → Companion avatar with cloth (.glb)**. The [Blender test](../scripts/test-blender-cloth.py) reopens the saved scene without the add-on and applies replacement movements.

### Reproduce the Unity test

Run the [headless test](../scripts/test-unity-cloth.py) with one or more animated Studio GLBs. It creates a temporary Unity project using only built-in packages. Set `--version` to the installed editor version if the path does not contain it. Omit `--package-dir` to verify without keeping the packages.

```sh
python3 scripts/test-unity-cloth.py \
  --unity "$HOME/Unity/Hub/Editor/6000.7.1f1/Editor/Unity" \
  --package-dir "$HOME/Downloads/Studio-cloth" \
  studio-scan.glb full-turn-live.glb full-turn-baked.glb Animated-face.glb
```

The [test harness](../scripts/VerifyUnityCloth.cs) plays the generated clip and samples opposite hip movements on two additional instances. It checks that every garment has fixed and free particles, the fixed particles follow the animation within 0.5 mm, and each garment responds to the reversed movement by more than 0.1 mm relative to its pins. It also checks the collision references, embedded texture, removal of recorded cloth shapes and preservation of the jaw shape on a Studio head.
