# Hair and garment motion after export

Choose **live** for a runtime that solves `VRMC_springBone` 1.0 or **baked** for standard glTF animation playback. A GLB stores data. Its viewer supplies the solver. A viewer that ignores the optional extension still plays the body and face clips in a live GLB, but secondary movement requires a compatible runtime. See the [export tests](src/cloth.node.test.ts) and the independent check below.

## Export a test character

Use this recipe in a Workshop project. Save the resulting ArrayBuffer as `avatar.glb`. For a quick visual check, use the tunic and braids so both moving regions are easy to see.

```ts
import { exportGlb, starter } from '@ci-avatar/creator'

const recipe = {
  ...starter('person'),
  outfit: 'tunic' as const,
  hair: 'braids' as const,
  hairMotion: 65,
  clothMotion: 85
}
const bytes = await exportGlb(recipe, 'live')
```

| API | Playback | Verification |
| --- | --- | --- |
| `exportGlb(recipe)` | Rest rig with optional springs. Supply a new body animation. | [Spring layout](src/cloth.node.test.ts) |
| `exportGlb(recipe, 'live')` | Body and face clips with spring rotations left free for the runtime. | [Reopened GLB](src/cloth.node.test.ts) |
| `exportGlb(recipe, true)` | Standard joint tracks include sampled motion. No live spring extension. Changing the body animation requires a new bake or a live export. | [Cloth](src/cloth.node.test.ts) · [Hair](src/hair.test.ts) |
| `exportVrm(recipe, author)` from `@ci-avatar/creator/vrm` | Standing humanoid with springs. Supply motion in a VRM host. | [VRM](src/cloth.node.test.ts) · [Chair](src/chair.test.ts) |

## Verify a new motion with Pixiv

Save this independent Node example as `check.mjs` beside the exported GLB. With `three@0.182.0` and `@pixiv/three-vrm@3.5.4` available in that project, run `node check.mjs avatar.glb`. The script reads a local file, ignores its clips and applies a new two-second hip turn and head turn. It measures hem motion in pelvis coordinates to exclude rigid movement of the entire avatar.

```js
import { readFile } from 'node:fs/promises'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMSpringBoneLoaderPlugin } from '@pixiv/three-vrm'

const bytes = await readFile(process.argv[2])
const loader = new GLTFLoader().register(parser => new VRMSpringBoneLoaderPlugin(parser))
const { scene, userData } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
const springs = userData.vrmSpringBoneManager
if (!springs?.joints.size) throw Error('Export live springs first')

const hips = scene.getObjectByName('Hips')
const head = scene.getObjectByName('Head')
const braid = scene.getObjectByName('HairLeft_0')
const top = scene.getObjectByName('Top')
if (!braid || !scene.getObjectByName('Hem_0_0') || !top) throw Error('Use the example recipe')

function step() {
  scene.updateMatrixWorld(true)
  springs.update(1 / 60)
}
function edge() {
  const vertex = top.getVertexPosition(0, new Vector3())
  return hips.worldToLocal(vertex.applyMatrix4(top.matrixWorld))
}
for (let i = 0; i < 48; i++) step()
const start = edge()
const rest = braid.quaternion.clone()
let hem = 0
let hair = 0
for (let i = 0; i < 120; i++) {
  hips.position.x = 0.037 * Math.sin(i * 0.173)
  hips.rotation.set(0, 0.24 * Math.sin(i * 0.19), 0.17 * Math.sin(i * 0.117))
  head.rotation.y = 0.21 * Math.sin(i * 0.29)
  step()
  hem = Math.max(hem, edge().distanceTo(start))
  hair = Math.max(hair, braid.quaternion.angleTo(rest))
}
console.log({ joints: springs.joints.size, millimetres: 1000 * hem, radians: hair })
if (!(hem > 0.001 && hair > 0.001)) throw Error('Missing secondary motion')
```

The example recipe has 32 simulated joints, including 24 in the hem and eight in the braids. The two displacements should be positive. The [skin and spring tests](src/cloth.node.test.ts) and [hair tests](src/hair.test.ts) check attachment, motion, reset and export.

In a render loop, apply the body animation first, update world matrices, call `springs.update(deltaSeconds)` once and render. Avoid keying the `Hem_*` and `Hair*` joints in replacement clips. After a teleport, refresh the world matrices and call `springs.reset()`. For VRM, load with Pixiv’s `VRMLoaderPlugin` and use `gltf.userData.vrm.update(deltaSeconds)`, which advances its own springs. Running two solvers on the same joints can cause jitter.

## Scope and limits

- The [Workshop cloth tests](src/cloth.node.test.ts) cover the lower edge and trim on the hoodie, jacket, flight suit and tunic. `clothMotion` accepts 0–100. Zero or omission keeps the original skin without hem guides. Trousers, sleeves, detachable packs and creature coats receive no hem simulation.
- The [local solver](src/clothMotion.ts) links nearby sections to resist stretching and shear. The [exported springs](src/cloth.ts) approximate this with independent vertical strips and waist and thigh capsules. They cannot encode the links between strips. Neither path supplies full surface self-collision, and fast movement or extreme poses can still cause intersections. Results can differ by runtime.
- [Hair tests](src/hair.test.ts) cover braids, bob, curls, short hair and crest. `hairMotion` defaults to 65. Zero, wrap and no hair omit the guides. The solver moves groups of hair with simplified head and shoulder contacts.
- In a Three.js project with the Workshop source, the [live reload test](src/cloth.node.test.ts) demonstrates `updateCloth(scene, elapsedSeconds)` after posing. Use `updateHair` the same way. Both accept a third argument of `true` to reset. The built-in `poseAvatar` already advances both simulations.
