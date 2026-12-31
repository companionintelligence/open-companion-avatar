import { BufferGeometry, MathUtils, Matrix4, Vector3, type SkinnedMesh } from 'three'
import type { Joint } from './body'
import { isRecipe } from '@ci-avatar/creator/recipes'

// The recipe is an editing hint. A marker alone does not prove the GLB
// contains an HM08 body, or that its expression targets are still present.
export function workshopPortrait(
  metadata: unknown,
  surfaces: Set<string | undefined>,
  joints: Set<string | undefined>,
  shapes: Set<string>
) {
  if (
    isRecipe(metadata) &&
    metadata.portrait &&
    (surfaces.has('Wardrobe') || surfaces.has('Wolf3D_Outfit_Top')) &&
    ['Eyes', 'Brows', 'Lashes', 'Mouth'].every((name) => surfaces.has(name)) &&
    ['Hips', 'Head', 'Neck', 'Spine2', 'LeftEye', 'RightEye'].every((name) => joints.has(name)) &&
    ['jawOpen', 'eyeBlinkLeft', 'eyeBlinkRight', 'mouthSmileLeft', 'mouthSmileRight'].every((name) => shapes.has(name))
  )
    return metadata
}

// All distances are in the neutral Workshop skeleton's metre frame. Sample
// the actual neck below the jaw, clear of the shirt collar and shoulders.
function neckline(body: SkinnedMesh, height: number) {
  const p = body.geometry.attributes.position
  const y = height - 0.13
  const v = new Vector3()
  let width = 0,
    back = Infinity,
    front = -Infinity
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(body.bindMatrix)
    if (Math.abs(v.y - y) > 0.007 || Math.abs(v.x) > 0.08) continue
    width = Math.max(width, Math.abs(v.x))
    back = Math.min(back, v.z)
    front = Math.max(front, v.z)
  }
  if (!(width > 0.025 && front - back > 0.05 && front - back < 0.18)) {
    throw Error('Could not locate the Workshop neckline.')
  }
  return { y, z: (front + back) / 2, rx: Math.min(width, 0.06), rz: Math.min((front - back) / 2, 0.06) }
}

// Tuck each surface a centimetre inside the other. The overlap moves with
// the same neck joint on both skeletons even during independent head turns.
// A horizontal cut alone can leave a gap once the actor looks up.
function trim(mesh: SkinnedMesh, neck: Joint, ring: ReturnType<typeof neckline>, transform?: Matrix4) {
  const original = mesh.geometry
  const toBody = mesh.bindMatrix.clone()
  if (transform) toBody.premultiply(transform)
  const local = toBody.clone().invert()
  const slot = mesh.skeleton.bones.indexOf(neck.bone)
  const g = transform ? original.clone() : new BufferGeometry()
  // Do not clone the body's 66 dense facial deltas. Its original dictionary
  // and live weights stay on the mesh and continue driving the V4 controls.
  if (!transform) for (const [name, attr] of Object.entries(original.attributes)) g.setAttribute(name, attr.clone())
  const { position, normal, skinWeight, skinIndex } = g.attributes
  if (!position || !skinWeight || !skinIndex || slot < 0) throw Error('Expected a skinned portrait neck.')
  const keep = new Uint8Array(position.count)
  const v = new Vector3()
  const n = new Vector3()
  const radial = new Vector3()
  const side = transform ? 1 : -1
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i).applyMatrix4(toBody)
    const d = (v.y - ring.y) * side
    keep[i] = Number(d >= -0.01)
    if (d >= 0.03) continue
    const t = 1 - MathUtils.smoothstep(d, 0, 0.03)
    const angle = Math.atan2((v.z - ring.z) / ring.rz, v.x / ring.rx)
    const x = Math.cos(angle),
      z = Math.sin(angle)
    const radius = 1 - 0.16 * MathUtils.smoothstep(-d, 0, 0.01)
    v.x = MathUtils.lerp(v.x, x * ring.rx * radius, t)
    v.z = MathUtils.lerp(v.z, ring.z + z * ring.rz * radius, t)
    if (!keep[i]) v.y = ring.y - 0.01 * side
    v.applyMatrix4(local)
    position.setXYZ(i, v.x, v.y, v.z)
    if (normal) {
      radial.set(x / ring.rx, 0, z / ring.rz).transformDirection(local)
      n.fromBufferAttribute(normal, i).lerp(radial, t).normalize()
      normal.setXYZ(i, n.x, n.y, n.z)
    }
    if (d < 0.012) {
      skinIndex.setXYZW(i, slot, 0, 0, 0)
      skinWeight.setXYZW(i, 1, 0, 0, 0)
    }
  }
  const indices: number[] = []
  const source = original.index
  const count = source?.count ?? position.count
  for (let i = 0; i < count; i += 3) {
    const a = source?.getX(i) ?? i,
      b = source?.getX(i + 1) ?? i + 1,
      c = source?.getX(i + 2) ?? i + 2
    if (keep[a] || keep[b] || keep[c]) indices.push(a, b, c)
  }
  if (!indices.length || indices.length === count) throw Error('The portrait does not reach the neckline.')
  g.setIndex(indices)
  g.computeBoundingSphere()
  return g
}

export function seatWorkshopNeck(
  body: SkinnedMesh,
  neck: Joint,
  skin: SkinnedMesh,
  collar: Joint,
  fit: { height: number; transform: Matrix4 }
) {
  const ring = neckline(body, fit.height)
  const original = body.geometry
  const head = skin.geometry
  const lower = trim(body, neck, ring)
  const upper = trim(skin, collar, ring, fit.transform)
  body.geometry = lower
  skin.geometry = upper
  return () => {
    body.geometry = original
    skin.geometry = head
    lower.dispose()
    upper.dispose()
  }
}
