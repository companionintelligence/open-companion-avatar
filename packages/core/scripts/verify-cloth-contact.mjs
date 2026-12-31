// Run directly on a scan or live GLB. The loaded rig uses only the
// external VRMC_springBone implementation, with textures skipped in Node.
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import assert from 'node:assert/strict'
import { Texture, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMSpringBoneLoaderPlugin } from '@pixiv/three-vrm'

async function verify(bytes, contacts) {
  const loader = new GLTFLoader()
  loader.register(() => ({ name: 'IgnoreImages', loadTexture: () => Promise.resolve(new Texture()) }))
  loader.register((parser) => new VRMSpringBoneLoaderPlugin(parser))
  const { scene, parser, userData } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
  const ext = parser.json.extensions?.VRMC_springBone
  assert(
    ext?.colliders?.some((c) => c.shape.capsule),
    'Expected a live GLB with cloth capsules'
  )
  const springs = userData.vrmSpringBoneManager
  const joint = (pattern) => [...springs.joints].find((j) => pattern.test(j.bone.name))
  const left = joint(/^Trouser_LeftLeg_LB_0$/)
  const right = joint(/^Trouser_RightLeg_RB_0$/)
  assert(left && right, 'This contact test needs both trouser cuffs')
  if (!contacts) right.colliderGroups = []
  const moving = right.bone.parent
  const tail = (j) => j.bone.children.find((c) => c.name.endsWith('_1')).getWorldPosition(new Vector3())
  scene.updateMatrixWorld(true)
  const start = moving.position.clone()
  const destination = tail(left)
    .sub(tail(right))
    .add(new Vector3(-0.004, 0, 0))
  const end = moving.parent.worldToLocal(moving.getWorldPosition(new Vector3()).add(destination))
  // After import, sweep the lower right leg to compress the two hems.
  // Settle to remove any lag caused by inertia. No stored clip is used.
  for (let i = 0; i <= 150; i++) {
    const t = Math.min(1, i / 90)
    moving.position.lerpVectors(start, end, t * t * (3 - 2 * t))
    scene.updateMatrixWorld(true)
    springs.update(1 / 60)
  }
  scene.updateMatrixWorld(true)
  const panel = scene.getObjectByName('Wolf3D_Outfit_Bottom')
  assert(panel?.isSkinnedMesh, 'Missing skinned trousers')
  const skin = Array.from({ length: panel.geometry.attributes.position.count }, (_, i) =>
    panel.localToWorld(panel.getVertexPosition(i, new Vector3()))
  )
  return { spacing: tail(left).distanceTo(tail(right)) * 1000, skin }
}

assert(process.argv.length > 2, 'Pass one or more Studio live GLBs with trousers')
for (const path of process.argv.slice(2)) {
  const bytes = await readFile(path)
  const without = await verify(bytes, false)
  const withContacts = await verify(bytes, true)
  // Check actual skinned geometry as well as the invisible proxies.
  let maxSkinDeltaMm = 0
  for (const [i, point] of without.skin.entries())
    maxSkinDeltaMm = Math.max(maxSkinDeltaMm, point.distanceTo(withContacts.skin[i]) * 1000)
  console.log(basename(path), { disabledMm: without.spacing, enabledMm: withContacts.spacing, maxSkinDeltaMm })
  assert(without.spacing < 7 && withContacts.spacing > 17, 'Expected moving capsules to separate the loaded spring tips')
  assert(maxSkinDeltaMm > 1, 'Expected collision to move the garment surface')
}
