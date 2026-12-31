import { Bone, Matrix4, Mesh, Object3D, SkinnedMesh, Vector3 } from 'three'
import { workshopPortrait } from './workshop'

/** Look up a joint's neutral model transform even when the body is already walking. */
function joint(mesh: SkinnedMesh, name: string) {
  const skeleton = mesh.skeleton
  const slot = skeleton.bones.findIndex((b) => b.name === name)
  if (slot < 0 || !skeleton.boneInverses[slot]) throw Error('Missing portrait joint ' + name)
  const bone = skeleton.bones[slot]
  const inverse = skeleton.boneInverses[slot]
  const rest = inverse.clone().invert()
  const position = new Vector3().setFromMatrixPosition(rest)
  if (!rest.elements.every(Number.isFinite) || !rest.determinant()) throw Error('Invalid portrait bind pose.')
  return { bone, inverse, rest, position }
}

export type Joint = ReturnType<typeof joint>

export function portraitBody(root: Object3D) {
  let face: SkinnedMesh | undefined
  const hidden = new Map<Mesh, boolean>()
  const meshes: Mesh[] = []
  let clothing = false
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return
    meshes.push(node)
    if (!(node instanceof SkinnedMesh) || Array.isArray(node.material)) return
    const name = node.material.name
    if (name === 'f007_body') clothing = true
    if (name === 'f007_head' || name === 'f007_opacity') {
      hidden.set(node, node.visible)
      if (name === 'f007_head') face = node
    }
  })
  const detailed = meshes.find((mesh) => mesh.name === 'Expression')
  const workshop =
    detailed instanceof SkinnedMesh &&
    detailed.material.name === 'Complexion' &&
    !!workshopPortrait(
      root.userData.avatarWorkshop,
      new Set(meshes.map((mesh) => mesh.name)),
      new Set(detailed.skeleton.bones.map((b) => b.name)),
      new Set(Object.keys(detailed.morphTargetDictionary ?? {}))
    )
  if (workshop) {
    face = detailed
    // Skin runs continuously from forehead to feet. The collar adapter
    // crops that mesh. Hide only the separate parts of the original head.
    const parts = new Set([
      'Eyes',
      'Lashes',
      'Brows',
      'Mouth',
      'HairRoots',
      'HairStrands',
      'HairFibres',
      'HairWisps',
      'Frames',
      'Glass',
      'Jewelry',
      'Charms'
    ])
    for (const mesh of meshes) if (parts.has(mesh.name)) hidden.set(mesh, mesh.visible)
  }
  if (!(workshop || clothing) || !face || !face.morphTargetDictionary || !face.morphTargetInfluences) {
    throw Error('Choose a detailed Workshop human, June or a fitted Female 07 body.')
  }
  const head = joint(face, workshop ? 'Head' : 'Bip01_Head')
  const neck = joint(face, workshop ? 'Neck' : 'Bip01_Neck')
  const trunk = joint(face, workshop ? 'Spine2' : 'Bip01_Spine2')
  const left = joint(face, workshop ? 'LeftEye' : 'Bip01_LEye')
  const right = joint(face, workshop ? 'RightEye' : 'Bip01_REye')
  return {
    workshop,
    face,
    head,
    neck,
    trunk,
    left,
    right,
    hide() {
      for (const mesh of hidden.keys()) mesh.visible = false
    },
    restore() {
      for (const [mesh, visible] of hidden) mesh.visible = visible
    }
  }
}

/** V4 uses five sibling joints. Neither the bust nor its eyes inherit neck rotation. */
export function portraitHead(root: Object3D) {
  let skin: SkinnedMesh | undefined
  const surfaces: SkinnedMesh[] = []
  root.traverse((node) => {
    if (!(node instanceof SkinnedMesh)) return
    if (Array.isArray(node.material)) throw Error('Expected separate V4 portrait materials.')
    if (node.material.name === 'skin') skin = node
    surfaces.push(node)
  })
  if (
    !skin ||
    !['blink', 'smile', 'jaw'].every((key) => Number.isInteger(skin?.morphTargetDictionary?.[key]))
  ) {
    throw Error('Choose a V4 head with skin, blink, smile and jaw shapes.')
  }
  const head = joint(skin, 'rig_head')
  const neck = joint(skin, 'rig_neck')
  const trunk = joint(skin, 'rig_still')
  const left = joint(skin, 'rig_left_eye')
  const right = joint(skin, 'rig_right_eye')
  if ([head, neck, trunk, left, right].some((j) => !(j.bone instanceof Bone) || j.bone.parent !== root)) {
    throw Error('Choose the original V4 head with its five separate joints.')
  }
  return { skin, surfaces, head, neck, trunk, left, right }
}

type EyePair = { left: Joint; right: Joint }
const centre = (pair: EyePair) => pair.left.position.clone().lerp(pair.right.position, 0.5)
const width = (pair: EyePair) => pair.left.position.distanceTo(pair.right.position)

export function fitPortrait(body: EyePair, portrait: EyePair) {
  for (const pair of [body, portrait]) {
    const distance = width(pair)
    if (!(distance >= 0.045 && distance <= 0.077)) throw Error('Portrait eyes need a metre-scale bind pose.')
  }
  const scale = Math.min(1.04, Math.max(0.94, width(body) / width(portrait)))
  const eyes = centre(body)
  const offset = eyes.clone().addScaledVector(centre(portrait), -scale)
  return {
    scale,
    height: eyes.y,
    transform: new Matrix4().makeScale(scale, scale, scale).setPosition(offset)
  }
}

/**
 * June's neckline dips below the open triangle fan at the front of a V4 bust.
 * Extend only the fixed lower bib under that neckline, leaving the face, skin
 * weights and original shared geometry untouched. The collar covers the edge.
 */
export function seatCollar(skin: SkinnedMesh) {
  const original = skin.geometry
  const geometry = original.clone()
  const position = geometry.getAttribute('position')
  if (!position) return () => geometry.dispose()
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i),
      z = position.getZ(i)
    if (y >= -0.14 || z <= -0.06) continue
    const t = Math.min(1, (-y - 0.14) / 0.065) * Math.min(1, (z + 0.06) / 0.05)
    position.setY(i, y - 0.04 * t)
    position.setZ(i, z + 0.015 * t)
  }
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  skin.geometry = geometry
  return () => {
    skin.geometry = original
    geometry.dispose()
  }
}
