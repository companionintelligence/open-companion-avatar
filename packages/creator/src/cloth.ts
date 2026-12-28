import { Bone, MathUtils, SkinnedMesh, Vector3, type Object3D, type Skeleton } from 'three'
import type { Recipe } from './types'
import { isCreature } from './types'
import { hemCount, hemName, bodyCapsules } from './clothProfile'
export { updateCloth } from './clothMotion'

// The lower shell and its contrasting trim share the same two-dimensional
// skin map. Only transfer pelvic weight, preserving the planted thigh or
// torso influences, even on the flared tunic. Keep glTF's four-slot limit.
export function rigCloth(scene: Object3D, r: Recipe, skeleton: Skeleton) {
  if (!r.clothMotion || isCreature(r.family)) return
  const top = scene.getObjectByName('Top')
  const details = scene.getObjectByName('Details')
  if (!(top instanceof SkinnedMesh) || !(details instanceof SkinnedMesh)) return
  const hips = skeleton.getBoneByName('Hips')!
  const pelvis = skeleton.bones.indexOf(hips)
  const start = skeleton.bones.length
  const tunic = r.outfit === 'tunic'
  // Sample the actual tailored rings, including changes to hip width.
  const levels = tunic ? [0.883, 0.809, 0.698] : [0.914, 0.875, 0.823]
  const position = top.geometry.attributes.position
  const rings = levels.map((y) => {
    const row: Vector3[] = []
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getY(i) - y) > 1e-5) continue
      const point = new Vector3().fromBufferAttribute(position, i)
      if (Math.hypot(point.x, point.z) > 0.04) row.push(point)
    }
    return row
  })
  if (rings.some((row) => row.length !== 36)) throw new Error('Expected three Workshop garment rings')
  for (let column = 0; column < hemCount; column++) {
    let parent = hips
    for (const [row, ring] of rings.entries()) {
      const bone = new Bone()
      bone.name = hemName(column) + '_' + row
      bone.position.copy(ring[(column * ring.length) / hemCount])
      parent.attach(bone)
      skeleton.bones.push(bone)
      parent = bone
    }
  }
  hips.updateWorldMatrix(true, true)
  skeleton.calculateInverses()
  skeleton.init()

  const width = rings[2][9].x,
    depth = rings[2][0].z
  const transfer = (tunic ? 0.83 : 0.59) * Math.sqrt(r.clothMotion / 100)
  for (const mesh of [top, details]) {
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i)
      if (y > levels[0] || y < levels[2] - 0.005) continue
      const x = position.getX(i) / width,
        z = position.getZ(i) / depth
      if (Math.hypot(x, z) < 0.4 || skinIndex.getX(i) !== pelvis) continue
      const column = ((Math.atan2(x, z) / (2 * Math.PI) + 1) % 1) * hemCount
      const left = Math.floor(column),
        f = column - left
      const row = y < levels[1] - 0.001 ? 1 : 0
      const original = skinWeight.getX(i)
      const movable = original * transfer * (1 - MathUtils.smoothstep(y, levels[1] - 0.008, levels[0]))
      if (movable < 1e-6) continue
      skinWeight.setX(i, original - movable)
      skinWeight.setZ(i, movable * (1 - f))
      skinWeight.setW(i, movable * f)
      skinIndex.setZ(i, start + 3 * left + row)
      skinIndex.setW(i, f === 0 ? 0 : start + 3 * ((left + 1) % hemCount) + row)
    }
  }
}

// VRMC_springBone is an optional approximation of the connected surface.
// Each vertical strip has a waist pin, a fold and a free edge. The tail
// radius accounts for the band thickness in collisions with both thighs.
export function clothSprings(nodes: { name?: string }[], r: Recipe) {
  if (!r.clothMotion || isCreature(r.family)) return
  const index = (name: string) => nodes.findIndex((n) => n.name === name)
  const amount = r.clothMotion / 100
  const springs = Array.from({ length: hemCount }, (_, i) => ({
    name: hemName(i),
    colliderGroups: [0],
    joints: [0, 1, 2].map((j) => ({
      node: index(hemName(i) + '_' + j),
      hitRadius: 0.009,
      stiffness: (r.outfit === 'tunic' ? 2.15 : 3.65) * (1.9 - amount),
      gravityDir: [0, -1, 0],
      gravityPower: 0.19 * amount,
      dragForce: 0.68 - 0.36 * amount
    }))
  }))
  // Studio may supply its own clothing simulation and omit the Workshop rig.
  if (springs.some((s) => s.joints.some((j) => j.node < 0))) return
  const colliders = bodyCapsules(r).map(({ name, ...capsule }) => ({ node: index(name), shape: { capsule } }))
  if (colliders.some((c) => c.node < 0)) return
  return {
    specVersion: '1.0',
    springs,
    colliders,
    colliderGroups: [{ name: 'Waist and thighs', colliders: colliders.map((_, i) => i) }]
  }
}
