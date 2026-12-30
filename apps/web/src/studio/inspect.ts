import { PropertyBinding } from 'three'
import {
  canonicalMorphName,
  MorphTargetFaceRig,
  VrmExpressionFaceRig,
  speechCoverage,
  resolveBones,
  VRM_HUMAN_BONES
} from '@ci-avatar/engine'

// GLTFLoader strips punctuation from joint names. The Labrador has toe
// joints only. Count each leg once when both a foot and a toe are present.
export function pawCount(slots: string[]) {
  const feet = new Set<string>()
  for (const slot of slots) {
    const match = /^(front|rear)(?:foot|toe)(l|r)$/i.exec(slot.replace(/[._-]/g, ''))
    if (match) feet.add((match[1] + match[2]).toLowerCase())
  }
  return feet.size
}

type HumanMap = Record<string, { node: number }>
type Scene = {
  asset?: { version: string }
  nodes?: { name?: string }[]
  skins?: { joints: number[] }[]
  meshes?: { extras?: { targetNames?: string[] } }[]
  extensions?: {
    VRMC_vrm?: {
      humanoid?: { humanBones?: HumanMap }
      expressions?: { preset?: Record<string, unknown>; custom?: Record<string, unknown> }
    }
    VRM?: {
      humanoid?: { humanBones?: { bone: string; node: number }[] }
      blendShapeMaster?: { blendShapeGroups?: { presetName?: string; name?: string }[] }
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
      // GLTFLoader binds mixamorig:Hips as mixamorigHips. Apply its exact punctuation and whitespace rules.
      return { name: PropertyBinding.sanitizeNodeName(nodes[i].name || ''), isBone: true }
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
    // createFaceRig selects a non-empty expression manager in preference to the
    // underlying meshes. Do not count speech targets the live rig cannot reach.
    const presets: Record<string, string> = { a: 'aa', i: 'ih', u: 'ou', e: 'ee', o: 'oh' }
    const expressions = [
      ...Object.keys(v1?.expressions?.preset ?? {}),
      ...Object.keys(v1?.expressions?.custom ?? {}),
      ...(v0?.blendShapeMaster?.blendShapeGroups ?? []).map((g) => {
        const key = g.presetName && g.presetName !== 'unknown' ? g.presetName : g.name || ''
        return Object.hasOwn(presets, key) ? presets[key] : key
      })
    ].filter(Boolean)
    const hasExpressions = expressions.length > 0
    const targets = (scene.meshes ?? []).flatMap((m) => m.extras?.targetNames ?? [])
    const active = hasExpressions ? expressions : targets.filter((n) => typeof n === 'string' && n).map(canonicalMorphName)
    const names = [...new Set(active)]
    const dictionary = Object.fromEntries(names.map((name, i) => [name, i]))
    const rig = hasExpressions
      ? new VrmExpressionFaceRig({ expressionMap: dictionary, setValue() {} })
      : new MorphTargetFaceRig([
          { morphTargetDictionary: dictionary, morphTargetInfluences: Array(names.length).fill(0) }
        ])
    return {
      slots: quadruped ? boneNames : slots,
      quadruped,
      names,
      ...speechCoverage(rig, hasExpressions),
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
