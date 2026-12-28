import { sparseExpressions } from './realSparse'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { registerHairSprings } from './hairExport'
import {
  isCreature,
  creditForPacks,
  createAvatar,
  readyAvatar,
  disposeAvatar,
  permissions,
  type VrmAccess,
  type Recipe,
} from './index'

const bones: Record<string, string> = {
  hips: 'Hips',
  spine: 'Spine',
  chest: 'Spine1',
  upperChest: 'Spine2',
  neck: 'Neck',
  head: 'Head',
}
for (const side of ['left', 'right']) {
  const prefix = side === 'left' ? 'Left' : 'Right'
  for (const [slot, name] of Object.entries({
    Eye: 'Eye',
    Shoulder: 'Shoulder',
    UpperArm: 'Arm',
    LowerArm: 'ForeArm',
    Hand: 'Hand',
    UpperLeg: 'UpLeg',
    LowerLeg: 'Leg',
    Foot: 'Foot',
    Toes: 'ToeBase',
  })) {
    bones[side + slot] = prefix + name
  }
  for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Little']) {
    const parts =
      finger === 'Thumb'
        ? ['Metacarpal', 'Proximal', 'Distal']
        : ['Proximal', 'Intermediate', 'Distal']
    parts.forEach((part, i) => {
      bones[side + finger + part] =
        prefix + 'Hand' + (finger === 'Little' ? 'Pinky' : finger) + (i + 1)
    })
  }
}

const expressions: Record<string, string[]> = {
  blink: ['eyeBlinkLeft', 'eyeBlinkRight'],
  blinkLeft: ['eyeBlinkLeft'],
  blinkRight: ['eyeBlinkRight'],
  happy: ['mouthSmileLeft', 'mouthSmileRight'],
  sad: ['mouthFrownLeft', 'mouthFrownRight'],
  angry: ['browDownLeft', 'browDownRight'],
  surprised: ['browInnerUp', 'jawOpen'],
  aa: ['viseme_aa'],
  ee: ['viseme_E'],
  ih: ['viseme_I'],
  oh: ['viseme_O'],
  ou: ['viseme_U'],
  lookUp: ['eyeLookUpLeft', 'eyeLookUpRight'],
  lookDown: ['eyeLookDownLeft', 'eyeLookDownRight'],
  lookLeft: ['eyeLookOutLeft', 'eyeLookInRight'],
  lookRight: ['eyeLookInLeft', 'eyeLookOutRight'],
}

type Document = {
  nodes: { name: string; mesh?: number }[]
  meshes: { extras?: { targetNames?: string[] } }[]
  extensions?: Record<string, unknown>
}

// Use the final glTF indices. A bone's offset in the skin palette is not a node ID.
function bind(doc: Document, author: string, family: string, access: VrmAccess) {
  const humanBones: Record<string, { node: number }> = {}
  for (const [human, name] of Object.entries(bones)) {
    const node = doc.nodes.findIndex((n) => n.name === name)
    if (node < 0) throw new Error('Missing bone ' + name)
    humanBones[human] = { node }
  }
  const preset: Record<string, unknown> = {}
  for (const [channel, keys] of Object.entries(expressions)) {
    const morphTargetBinds = doc.nodes.flatMap(({ mesh }, node) => {
      if (mesh === undefined) return []
      const names = doc.meshes[mesh].extras?.targetNames ?? []
      return names.flatMap((name, index) =>
        keys.includes(name) ? [{ node, index, weight: 1 }] : [],
      )
    })
    if (morphTargetBinds.length) preset[channel] = { morphTargetBinds }
  }
  return {
    specVersion: '1.0',
    meta: {
      name: 'Workshop ' + family,
      authors: [author],
      licenseUrl: 'https://vrm.dev/licenses/1.0/',
      avatarPermission: access === 'personal' ? 'onlyAuthor' : 'everyone',
      commercialUsage: access === 'commercial' ? 'corporation' : 'personalNonProfit',
      allowRedistribution: access !== 'personal',
      modification: access === 'personal' ? 'prohibited' : 'allowModificationRedistribution',
    },
    humanoid: { humanBones },
    expressions: { preset },
    lookAt: { type: 'expression', offsetFromHeadBone: [0, 0.17, 0.184] },
  }
}

// VRM is an avatar interchange file. Export the T-pose, without motion clips.
export async function exportVrm(
  recipe: Recipe,
  author: string,
  access: VrmAccess = 'personal',
): Promise<ArrayBuffer> {
  if (typeof access !== 'string' || !Object.hasOwn(permissions, access))
    throw new Error('Choose VRM permissions.')
  if (recipe.seated)
    throw new Error('Export a seated character as GLB to preserve its chair and posture.')
  if (isCreature(recipe.family))
    throw new Error('Use GLB for a four-legged avatar. VRM requires a humanoid.')
  const by = author.trim()
  if (!by || by.length > 80 || Array.from(by).some((c) => c.charCodeAt(0) < 32))
    throw new Error('Enter a single author name up to 80 characters.')
  const scene = createAvatar(recipe)
  await readyAvatar(scene)
  const writer = new GLTFExporter()
  if (recipe.portrait) sparseExpressions(writer)
  registerHairSprings(writer, recipe)
  writer.register((context) => ({
    afterParse() {
      const { json, extensionsUsed } = context as unknown as {
        json: Document
        extensionsUsed: Record<string, boolean>
      }
      json.extensions ??= {}
      const vrm = bind(json, by, recipe.family, access)
      if (recipe.pack) {
        const credit = creditForPacks(recipe)
        Object.assign(vrm.meta, { thirdPartyLicenses: credit })
        Object.assign((json as unknown as { asset: object }).asset, {
          copyright: credit,
        })
      }
      json.extensions.VRMC_vrm = vrm
      extensionsUsed.VRMC_vrm = true
    },
  }))
  try {
    const binary = await writer.parseAsync(scene, { binary: true, trs: true })
    if (!(binary instanceof ArrayBuffer)) throw new Error('Expected a binary VRM.')
    return binary
  } finally {
    disposeAvatar(scene)
  }
}
