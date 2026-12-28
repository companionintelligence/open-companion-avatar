import { MathUtils, Quaternion, Vector3, type Object3D } from 'three'
import type { Performance } from './motionInference'

export const fixedContact = 2

// Evaluate forward kinematics in Armature space, where the final hip track
// and the fitted leg lengths use the same units. Preserve foot orientation
// (and thus heel/toe roll and the already measured sole clearance).
export function legAt(bones: Object3D[], rotations: Float32Array[], root: Vector3, frame: number, side: number) {
  const read = (joint: number) => new Quaternion().fromArray(rotations[joint], frame * 4).normalize()
  const hips = read(0)
  const thigh = hips.clone().multiply(read(1 + side))
  const calf = thigh.clone().multiply(read(4 + side))
  const foot = calf.clone().multiply(read(7 + side))
  const hip = bones[1 + side].position.clone().applyQuaternion(hips).add(root)
  const upper = bones[4 + side].position.clone().applyQuaternion(thigh)
  const lower = bones[7 + side].position.clone().applyQuaternion(calf)
  const ankle = hip.clone().add(upper).add(lower)
  const toe = bones[10 + side].position.clone().applyQuaternion(foot).add(ankle)
  return { hips, thigh, calf, foot, hip, upper, lower, ankle, toe, shift: new Vector3() }
}
type Leg = ReturnType<typeof legAt>

// Fit one horizontal anchor per uninterrupted contact. A toe can remain
// planted through heel lift. During swing, blend the previous and next
// corrections, freeing the foot entirely during long strides and jumps.
function pin(legs: Leg[], motion: Performance, side: number) {
  const contact = (f: number) => {
    const i = 4 * f + 2 * side
    return motion.contacts[i + 1] ? 'toe' : motion.contacts[i] ? 'ankle' : undefined
  }
  const ease = Math.round(0.25 * motion.fps)
  let previous = -1
  for (let start = 0; start < legs.length; ) {
    const key = contact(start)
    if (!key) {
      start++
      continue
    }
    let end = start
    const anchor = new Vector3()
    // A measured stance wins over a noisy neighbouring model contact.
    // This prevents a following pivot from changing squat depth and knee travel.
    const stance = new Vector3()
    let fixed = 0
    while (end < legs.length && contact(end) === key) {
      const point = legs[end][key]
      anchor.add(point)
      if (motion.contacts[4 * end + 2 * side + 1] === fixedContact) {
        stance.add(point)
        fixed++
      }
      end++
    }
    if (fixed) anchor.copy(stance).divideScalar(fixed)
    else anchor.divideScalar(end - start)
    // Long pivots can put the mean near one end of the planted arc.
    // Project it into each frame's reachable disk before limiting individual
    // corrections, keeping the same anchor whenever a shared point exists.
    const reach = 0.5 * (legs[start].upper.length() + legs[start].lower.length())
    const offset = new Vector3()
    for (let pass = 0; pass < 8; pass++) {
      let moved = false
      for (let f = start; f < end; f++) {
        offset.subVectors(legs[f][key], anchor).setY(0)
        const length = offset.length()
        if (length <= reach + 0.000001) continue
        anchor.addScaledVector(offset, 1 - reach / length)
        moved = true
      }
      if (!moved) break
    }
    for (let f = start; f < end; f++) {
      const leg = legs[f]
      // A measured stance already has an exact ankle and bend plane.
      // A distant contact during a neighbouring turn must not shift it.
      if (motion.contacts[4 * f + 2 * side + 1] !== fixedContact)
        leg.shift.subVectors(anchor, leg[key]).setY(0).clampLength(0, reach)
    }
    for (let f = previous + 1; f < start; f++) {
      const shift = legs[f].shift
      const span = Math.min(ease, start - previous)
      if (previous >= 0) shift.addScaledVector(legs[previous].shift, 1 - MathUtils.smoothstep(f - previous, 0, span))
      shift.addScaledVector(legs[start].shift, 1 - MathUtils.smoothstep(start - f, 0, span))
    }
    previous = end - 1
    start = end
  }
  if (previous >= 0)
    for (let f = previous + 1; f < legs.length; f++)
      legs[f].shift.addScaledVector(legs[previous].shift, 1 - MathUtils.smoothstep(f - previous, 0, ease))
}

function stretch(leg: Leg) {
  const ray = leg.ankle.clone().add(leg.shift).sub(leg.hip)
  const limit = leg.upper.length() + leg.lower.length() - 0.0001
  return MathUtils.clamp(-ray.y - Math.sqrt(Math.max(0, limit * limit - ray.x * ray.x - ray.z * ray.z)), 0, 0.05)
}

export function solveLeg(
  leg: Leg,
  drop: number,
  rotations: Float32Array[],
  frame: number,
  side: number,
  kneeAxis?: Vector3
) {
  if (leg.shift.lengthSq() < 1e-10 && drop === 0) return
  const { upper, lower, ankle, hip, thigh, calf, hips, foot } = leg
  const a = upper.length(),
    b = lower.length()
  const ray = ankle.clone().add(leg.shift).sub(hip)
  ray.y += drop
  // Maintain shoe height when a requested stride exceeds the leg's reach.
  const horizontal = ray
    .clone()
    .setY(0)
    .clampLength(0, Math.sqrt(Math.max(0, (a + b - 0.0001) ** 2 - ray.y ** 2)))
  ray.x = horizontal.x
  ray.z = horizontal.z
  const length = ray.length()
  if (length < Math.abs(a - b) + 1e-4) return
  const axis = ray.clone().normalize()
  // Preserve the knee plane as the target moves. At full extension its
  // projection can flip, so use the forward direction of the hips there.
  const old = upper.clone().add(lower).normalize()
  const bend = upper.clone().addScaledVector(old, -upper.dot(old))
  if (bend.length() < 0.02) {
    const front = new Vector3(0, 0, 1).applyQuaternion(hips)
    bend.lerp(
      front.addScaledVector(old, -front.dot(old)).setLength(0.02),
      1 - MathUtils.smoothstep(bend.length(), 0.001, 0.02)
    )
  }
  // The bend plane of a nearly straight scanned leg is poorly determined.
  // Blend toward a known movement axis during a controlled crouch.
  if (kneeAxis) bend.lerp(kneeAxis.clone().projectOnPlane(old).setLength(0.03), MathUtils.smoothstep(drop, 0, 0.018))
  if (bend.lengthSq() < 1e-10) return
  bend.applyQuaternion(new Quaternion().setFromUnitVectors(old, axis))
  const along = (a * a - b * b + length * length) / (2 * length)
  const knee = axis.multiplyScalar(along).add(bend.setLength(Math.sqrt(Math.max(0, a * a - along * along))))
  const align = (from: Vector3, to: Vector3, q: Quaternion) =>
    new Quaternion().setFromUnitVectors(from.normalize(), to.normalize()).multiply(q)
  const shin = align(lower, ray.sub(knee), calf)
  const femur = align(upper, knee, thigh)
  const write = (joint: number, parent: Quaternion, world: Quaternion) =>
    parent
      .clone()
      .invert()
      .multiply(world)
      .normalize()
      .toArray(rotations[joint + side], frame * 4)
  write(1, hips, femur)
  write(4, femur, shin)
  write(7, shin, foot)
}

export function lockFootsteps(
  motion: Performance,
  bones: Object3D[],
  positions: Float32Array,
  rotations: Float32Array[]
) {
  const roots = Array.from({ length: motion.frames }, (_, f) => new Vector3().fromArray(positions, 3 * f))
  const legs = [0, 1].map((side) => {
    const chain = roots.map((root, f) => legAt(bones, rotations, root, f, side))
    pin(chain, motion, side)
    return chain
  })
  // Both legs share a pelvis. Smooth a bounded height adjustment over
  // neighbouring frames so a long reach cannot create an abrupt dip.
  const drop = roots.map((_, f) => Math.max(stretch(legs[0][f]), stretch(legs[1][f])))
  const rate = 0.32 / motion.fps
  for (let f = 1; f < drop.length; f++) drop[f] = Math.max(drop[f], drop[f - 1] - rate)
  for (let f = drop.length - 2; f >= 0; f--) drop[f] = Math.max(drop[f], drop[f + 1] - rate)
  let block = 0
  for (let f = 0; f < drop.length; f++) {
    if (f >= motion.starts[block + 1]) block++
    // The measured gait or jump has already solved both legs.
    if (motion.goals[block].steps || motion.goals[block].jump) continue
    positions[3 * f + 1] -= drop[f]
    for (let side = 0; side < 2; side++) solveLeg(legs[side][f], drop[f], rotations, f, side)
  }
}
