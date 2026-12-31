# Live clothing after export

Use the self-contained live HTML export to change wind or motion offline. For another app, load the GLB with a runtime that reads `extras.workshopFabric` and advances the simulation after skeletal animation. An ordinary GLB viewer plays the animations it supports. Recorded cloth movement follows the saved performance. Changing the motion requires a solver to get a new physical response. A viewer with only spring-bone support can animate compatible guides. [Offline playback](demo/live.ts) · [Export and reload tests](src/fabric.test.ts) · [Spring guide](PHYSICS.md)

| Avatar | Simulated surfaces | Coverage check |
| --- | --- | --- |
| Fitted Humans | Torso, sleeves and trouser or skirt panels on six outfits. Animated GLB records cloth for included actions. Live HTML simulates new compatible movement. | [Nine-body checks and round trip](src/realCloth.test.ts) · [Export test](demo/check-lab.mjs) |
| Photo with Original, Vest, Jacket or Jersey | Fitted upper garment, including sleeves where present | [All six photo outfits](src/humanOutfit.test.ts) |
| Photo with Cape or Apron | Fitted upper garment and a separate loose panel in one contact solve | [Layer and reload tests](src/humanOutfit.test.ts) |
| Stylized biped with Hoodie, Flight, Tunic or Jacket | Upper garment and sleeves. Matching trim follows them. Enable cloth motion above zero before export. Older recipes without the setting stay rigid. | [Four cuts and trim tests](src/cloth.node.test.ts) |

On photo and stylized characters, trousers, footwear and custom pack additions retain their existing skinning. The original photo setting simulates the torso area identified during rigging. A photograph supplies a single visible surface, so photographed layers and individual pieces cannot be separated automatically. [Capture rig](src/humanRig.ts) · [Garment selection](src/fabric.ts)

## Replay the result without a solver

Choose **Record cloth to GLB** to bake a single clip. The recorder converts each deformed vertex back to bind space and writes standard morph targets with animation weights. It samples at roughly 16 keys per second, subject to a vertex budget. The final keys blend back toward the initial pose. For longer speech it repeats the four-second idle cloth cycle while facial animation follows the full recording. The saved motion can be interpolated differently from a running simulation. [Recording tests](src/recordFabric.test.ts) · [glTF animation channels](https://github.com/KhronosGroup/glTF/blob/main/specification/2.0/Specification.adoc#animations-channels)

Use the original animated or live GLB for integration and the editable base for changing outfits. The standalone HTML runs the simulation on the device with WebGL 2. A GLB cannot require an arbitrary viewer to run solver code. [Live runtime](demo/live.ts) · [Playback checks](demo/check-voice.mjs)

## Check your exported garment

In a copy of the Workshop source, install dependencies as in the [build guide](README.md#build-and-verify). Then run the checks locally.

```sh
pnpm build
node demo/verify-fabric.mjs /path/to/vest.glb /path/to/apron.glb /path/to/hoodie.glb
```

Choose an animated export containing the Walk clip. The [verifier](demo/verify-fabric.mjs) loads each binary with Three.js, skips image decoding and disallows external references. It starts at Walk's first pose, adds 26 mm of sideways hip sway to the clip and reverses the wind every three seconds. Over 540 frames at 60 Hz, a separate intersection test checks each nonincident edge against the collision triangles, including coplanar overlap and contacts between layers. For loose panels it reads the rendered triangles directly. For fitted clothes it tests the lower-resolution collision shells described below.

- `failedFrames` counts frames with at least one measured crossing. `firstFrame` starts at 1 and is null for a clean run.
- `contacts` counts corrective projections. A fold may need several corrections. Zero corrections can be normal for fabric that never touches itself.
- `peakOffsetMm` measures the largest difference between a simulated vertex and its guide. Each surface also reports `sampledRenderOffsetMm`, the largest movement measured twice per second across all its rendered vertices relative to skinning alone.
- The script exits unsuccessfully on a load error, a missing marked garment or Walk clip, nonfinite positions, a collapsed edge, less than 0.5 mm of sampled motion on any garment or any detected intersection. This checks the chosen frames and motion. It cannot prove all intermediate times or future animations collision-free.

## Use a different animation

Import the ESM build in a project using the same Three.js instance. Once your GLB loader has decoded `scene`, play your own animation on its bones. For each frame, advance any other rig controllers before the fabric. [Lifecycle tests](src/fabric.test.ts)

```js
import { createFabric } from './dist/creator.mjs'

const cloth = createFabric(scene)
if (!cloth.count) throw Error('Choose a Workshop avatar with cloth motion')

function frame(deltaSeconds) {
  mixer.update(deltaSeconds)
  cloth.update(deltaSeconds, 6)
  renderer.render(scene, camera)
}

// After a teleport or hard seek, call cloth.reset().
// Before replacing or removing a garment, call cloth.dispose().
```

Wind is a signed acceleration along world −Z in metres per second squared, clamped to ±20. The simulation uses a Y-up scene in metres. It integrates up to 50 ms per call in substeps of at most 10 ms. Recreate the solver after a scale or topology change. To save an actively simulated model, wrap the asynchronous export in `withFabricRest(scene, () => exporter.parseAsync(scene, { binary: true }))` so the temporary rendering surface is excluded. [Runtime](src/fabric.ts) · [Export test](src/fabric.test.ts)

## Mark a custom panel

Use one continuous, indexed triangle surface with common vertices at seams, a bound skeleton and at least one pinned and one movable vertex. Mark the mesh before exporting. Preserve node extras and vertex order when processing the GLB. If you reindex the geometry, update its pin indices. [Metadata checks](src/fabric.test.ts)

```js
import { markFabric } from './dist/creator.mjs'

markFabric(skinnedPanel, pinnedVertexIndices, {
  height: 1.75,
  thickness: 0.004,
  tether: 0.02
})
```

The node's `extras.workshopFabric` contains version 1, pins, avatar bind height in metres, contact separation in metres and the strength of attraction to the underlying skinned pose. The [runtime](src/fabric.ts) accepts at most 4,096 collision vertices and 8,192 collision triangles in total. Use one skeleton per simulation, as body contacts follow the first marked mesh.

## Contact model and limits

The [surface solver](src/fabricContacts.ts) considers every panel vertex against nonincident triangles and all unique, nonincident edge pairs. It prunes disjoint swept bounds, estimates first contact along linear substep trajectories and distributes corrections across the participating vertices. Pinned points preserve the animated pose. [Tests](src/fabric.test.ts) cover fast sweeps, narrow faces, folded neighbours and free and pinned contacts.

For `mode: "fitted"`, the [shell builder](src/fabricFitted.ts) measures the bind surface and constructs rings of 16 points around the torso and eight around each detected sleeve. All triangles of these collision surfaces participate. Fine render meshes can have up to 100,000 vertices, including duplicates at texture seams. The solver interpolates displacement onto those vertices and fades it to zero where the scan meets the body. Its collision checks do not cover each individual render triangle. Folds smaller than the ring spacing, fine trim, shoulder transitions and extreme poses can still intersect. For the horizontal bind pose used by stylized bipeds, `cut: "stylized"` selects a separate sleeve fit. As long as the live runtime owns the surface, it bypasses the recorded garment morphs and stylized hem rotations. [Reload tests](src/humanOutfit.test.ts) · [Stylized tests](src/cloth.node.test.ts)

The [body solver](src/fabricBody.ts) uses moving capsules for loose panels, with additional measurements from the captured torso and legs. Fitted garments stay close to animated guides. These are approximations of the wearer. The solver has finite iteration limits. Extreme acceleration, conflicting pins, degenerate triangles, fast changes of pose or a panel already intersecting itself can leave clipping or stretching. Inspect your own export under the motions you plan to use.
