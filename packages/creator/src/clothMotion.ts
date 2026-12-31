import { Bone, MathUtils, Quaternion, Vector3, type Object3D } from 'three'
import { bodyCapsules, hemCount, hemName } from './clothProfile'
import type { Recipe } from './types'

// Three rings of pins and particles. Distances are stored in bind metres,
// independent of the scene's placement and of the avatar height control.
function particle(bone: Bone, bind: Vector3, pin: boolean) {
  return {
    bone,
    bind,
    pin,
    point: new Vector3(),
    velocity: new Vector3(),
    before: new Vector3(),
    goal: new Vector3(),
    last: new Vector3(),
    anchor: new Vector3(),
    normal: new Vector3()
  }
}
type Particle = ReturnType<typeof particle>

function makeSurface(scene: Object3D) {
  const r = scene.userData.avatarWorkshop as Recipe | undefined
  const hips = scene.getObjectByName('Hips'),
    chest = scene.getObjectByName('Spine2')
  if (!r?.clothMotion || !hips || !chest) return null
  const motion = r.clothMotion / 100
  const tunic = r.outfit === 'tunic'
  const strips: Particle[][] = []
  for (let i = 0; i < hemCount; i++) {
    const strip: Particle[] = []
    const bind = new Vector3()
    for (let j = 0; j < 3; j++) {
      const bone = scene.getObjectByName(hemName(i) + '_' + j)
      if (!(bone instanceof Bone) || bone.parent !== (j === 0 ? hips : strip[j - 1].bone)) return null
      strip.push(particle(bone, bind.add(bone.position).clone(), j === 0))
    }
    strips.push(strip)
  }
  const particles = strips.flat()
  const links: { a: Particle; b: Particle; length: number; elasticity: number }[] = []
  function link(a: Particle, b: Particle, elasticity: number) {
    links.push({ a, b, length: a.bind.distanceTo(b.bind), elasticity })
  }
  // Weft resists spreading, diagonals resist shear. Close the last strip
  // against the first so there is no free boundary down the front.
  for (let i = 0; i < hemCount; i++) {
    const left = strips[i],
      right = strips[(i + 1) % hemCount]
    for (let j = 1; j < 3; j++) {
      link(left[j], right[j], 0.54)
      link(left[j - 1], right[j], 0.11)
      link(left[j], right[j - 1], 0.11)
      link(left[j - 1], left[j], 1)
    }
  }
  const bodies = bodyCapsules(r).map((c) => ({
    ...c,
    node: scene.getObjectByName(c.name),
    a: new Vector3(),
    axis: new Vector3()
  }))
  const offset = new Vector3(),
    nearest = new Vector3(),
    error = new Vector3(),
    aim = new Vector3()
  const inverse = new Quaternion(),
    turn = new Quaternion(),
    direction = new Vector3()
  const rate = (tunic ? 23 : 33) * (1.53 - 0.65 * motion)
  let previous: number | undefined
  return (seconds: number, reset: boolean) => {
    const dt = previous === undefined ? 0 : seconds - previous
    if (previous !== undefined && dt === 0 && !reset) return
    previous = seconds
    hips.updateWorldMatrix(true, true)
    const scale = hips.getWorldScale(offset).y
    if (scale <= 1e-6) return
    let restart = reset || dt <= 0 || dt > 0.2
    for (const p of particles) {
      p.goal.copy(p.bind).applyMatrix4(hips.matrixWorld)
      if (p.goal.distanceToSquared(p.last) > 0.16 * scale * scale) restart = true
      p.normal.copy(p.bind).setY(0).transformDirection(hips.matrixWorld)
    }
    if (restart) {
      for (const p of particles) {
        p.point.copy(p.goal)
        p.last.copy(p.goal)
        p.velocity.set(0, 0, 0)
        p.bone.quaternion.identity()
      }
      hips.updateMatrixWorld(true)
      return
    }
    for (const c of bodies) {
      if (!c.node) continue
      c.a.set(...c.offset).applyMatrix4(c.node.matrixWorld)
      c.axis
        .set(...c.tail)
        .applyMatrix4(c.node.matrixWorld)
        .sub(c.a)
    }
    const steps = Math.max(1, Math.ceil(dt * 120 - 1e-8)),
      h = dt / steps
    const drag = Math.exp(-1.43 * rate * h)
    for (let step = 1; step <= steps; step++) {
      for (const p of particles) {
        p.anchor.lerpVectors(p.last, p.goal, step / steps)
        if (p.pin) {
          p.point.copy(p.anchor)
          continue
        }
        p.before.copy(p.point)
        // The sewn upper shell tugs gently on the fabric as the trunk turns.
        aim.copy(p.bind)
        aim.y -= 0.34
        aim
          .applyMatrix4(chest.matrixWorld)
          .sub(p.goal)
          .clampLength(0, 0.06 * scale)
        error.subVectors(p.anchor, p.point).addScaledVector(aim, 0.14)
        p.velocity.addScaledVector(error, rate * rate * h)
        p.velocity.y -= 4.6 * scale * h
        p.point.addScaledVector(p.velocity.multiplyScalar(drag), h)
      }
      for (let pass = 0; pass < 4; pass++) {
        for (const { a, b, length, elasticity } of links) {
          offset.subVectors(b.point, a.point)
          const distance = offset.length()
          if (distance < 1e-8) continue
          offset.multiplyScalar((1 - (length * scale) / distance) * elasticity * (a.pin || b.pin ? 1 : 0.5))
          if (!a.pin) a.point.add(offset)
          if (!b.pin) b.point.sub(offset)
        }
        for (const p of particles) {
          if (p.pin) continue
          for (const c of bodies) {
            if (!c.node) continue
            const t = offset.subVectors(p.point, c.a).dot(c.axis) / Math.max(1e-9, c.axis.lengthSq())
            nearest.copy(c.a).addScaledVector(c.axis, MathUtils.clamp(t, 0, 1))
            offset.subVectors(p.point, nearest)
            const limit = (c.radius + 0.009) * scale
            if (offset.lengthSq() < limit * limit) p.point.copy(nearest).add(offset.setLength(limit))
          }
          // Respect the tapered waistband even between the leg capsules.
          offset.subVectors(p.point, p.anchor)
          const depth = offset.dot(p.normal)
          if (depth < -0.009 * scale) p.point.addScaledVector(p.normal, -0.009 * scale - depth)
        }
      }
      for (const p of particles)
        if (!p.pin)
          p.velocity
            .subVectors(p.point, p.before)
            .multiplyScalar(1 / h)
            .clampLength(0, 2 * scale)
    }
    for (const p of particles) p.last.copy(p.goal)
    // Recover FK rotations. Keeping bone translations constant lets ordinary
    // glTF rotation tracks reproduce the same surface without stretching.
    for (const strip of strips) {
      for (let j = 0; j < 2; j++) {
        const { bone } = strip[j],
          end = strip[j + 1]
        bone.parent!.getWorldQuaternion(inverse).invert()
        aim.subVectors(end.point, strip[j].point).applyQuaternion(inverse).normalize()
        direction.copy(end.bone.position).normalize()
        turn.setFromUnitVectors(direction, aim)
        const angle = 2 * Math.acos(Math.min(1, turn.w))
        bone.quaternion.identity().slerp(turn, Math.min(1, 0.39 / Math.max(1e-6, angle)))
        bone.updateMatrixWorld(true)
      }
    }
  }
}
const surfaces = new WeakMap<Object3D, ReturnType<typeof makeSurface>>()
export function updateCloth(scene: Object3D, seconds: number, reset = false) {
  if (!surfaces.has(scene)) surfaces.set(scene, makeSurface(scene))
  surfaces.get(scene)?.(seconds, reset)
}
