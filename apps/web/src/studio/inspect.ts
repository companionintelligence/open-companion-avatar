import {
  canonicalMorphName,
  MorphTargetFaceRig,
  VISEME_TO_ARKIT,
  resolveBones,
  VRM_HUMAN_BONES
} from '@ci-avatar/engine'

// Recognize the cat's four paw bindings in unmodified glTF headers and after
// GLTFLoader sanitizes bone names. This only affects local rig diagnostics.
export function pawCount(slots: string[]) {
  const feet = new Set(slots.map((slot) => slot.replace(/[._-]/g, '').toLowerCase()))
  return ['frontfootl', 'frontfootr', 'rearfootl', 'rearfootr'].filter((slot) => feet.has(slot)).length
}

type HumanMap = Record<string, { node: number }>
type Scene = {
  asset?: { version: string }
  nodes?: { name?: string }[]
  skins?: { joints: number[] }[]
  meshes?: { extras?: { targetNames?: string[] } }[]
  extensions?: {
    VRMC_vrm?: { humanoid?: { humanBones?: HumanMap }; expressions?: { preset?: Record<string, unknown> } }
    VRM?: {
      humanoid?: { humanBones?: { bone: string; node: number }[] }
      blendShapeMaster?: { blendShapeGroups?: { presetName?: string }[] }
    }
  }
}
export async function inspect(file: Blob) {
  const error = Error('Choose a binary GLB or VRM with a valid glTF 2 header and skin.')
  if (file.size < 20 || file.size > 128 * 1024 * 1024) throw error
  const h = new DataView(await file.slice(0, 20).arrayBuffer())
  const len = h.getUint32(12, true)
  if (
    h.getUint32(0, true) !== 0x46546c67 ||
    h.getUint32(4, true) !== 2 ||
    h.getUint32(8, true) !== file.size ||
    h.getUint32(16, true) !== 0x4e4f534a ||
    len > 4194304 ||
    !len ||
    len % 4 ||
    len + 20 > file.size
  )
    throw error
  try {
    const scene: Scene = JSON.parse(await file.slice(20, 20 + len).text())
    const nodes = scene.nodes
    if (scene.asset?.version !== '2.0' || !nodes?.length || !scene.skins?.length) throw error
    const joints = new Set(scene.skins.flatMap((s) => s.joints))
    const bones = [...joints].map((i) => {
      if (!Number.isInteger(i) || !nodes[i]) throw error
      return { name: nodes[i].name || '', isBone: true }
    })
    if (!bones.length) throw error
    const boneNames = bones.map(({ name }) => name)
    const quadruped = pawCount(boneNames) === 4 && !scene.extensions?.VRMC_vrm && !scene.extensions?.VRM
    const v1 = scene.extensions?.VRMC_vrm,
      v0 = scene.extensions?.VRM
    const map: HumanMap =
      v1?.humanoid?.humanBones ?? Object.fromEntries((v0?.humanoid?.humanBones ?? []).map((b) => [b.bone, b]))
    const slots = Object.keys(
      resolveBones(bones, {
        humanoid: (slot) => {
          const i = map[VRM_HUMAN_BONES[slot] ?? slot]?.node
          return joints.has(i) ? { name: nodes[i].name || slot, isBone: true } : null
        }
      })
    )
    const names = [
      ...new Set(
        [
          ...(scene.meshes ?? []).flatMap((m) => m.extras?.targetNames ?? []),
          ...Object.keys(v1?.expressions?.preset ?? {}),
          ...(v0?.blendShapeMaster?.blendShapeGroups ?? []).map((g) => g.presetName || '')
        ].filter((n) => typeof n === 'string' && n)
      )
    ]
    const rig = new MorphTargetFaceRig([
      {
        morphTargetDictionary: Object.fromEntries(names.map((name, i) => [name, i])),
        morphTargetInfluences: Array(names.length).fill(0)
      }
    ])
    const shapes = Object.keys(VISEME_TO_ARKIT).filter((id) => rig.has('viseme:' + id)).length
    return {
      slots: quadruped ? boneNames : slots,
      quadruped,
      names: names.map(canonicalMorphName),
      shapes,
      vrm: !!(v1 || v0)
    }
  } catch {
    throw error
  }
}
export function issues(slots: string[]) {
  return [
    'head',
    'neck',
    'hips',
    'spine',
    'leftArm',
    'rightArm',
    'leftForeArm',
    'rightForeArm',
    'leftHand',
    'rightHand'
  ].filter((s) => !slots.includes(s))
}
