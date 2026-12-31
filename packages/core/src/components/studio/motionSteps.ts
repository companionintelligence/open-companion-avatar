import { Euler, MathUtils, Quaternion, Vector3, type Object3D } from 'three'
import { legAt, solveLeg, fixedContact } from './motionFeet'
import { arcPoint } from './motionArc'
import { runningStep } from './motionRun'
import type { Goal } from './motionPlan'

// A step is one lift and landing. The last landing brings the trailing
// foot level. A sideways pair opens then closes instead of crossing legs.
export function walkingPairs(goal: Goal) {
  return goal.arc
    ? goal.arc.facing !== 'tangent'
    : goal.turn !== undefined || Math.abs(Math.sin(goal.bearing ?? 0)) > 0.5
}

// Share one clock between candidate scoring, counter-swing, and foot IK.
// Keep both feet on the ground briefly at each change of support.
export function stepAt(goal: Goal, frame: number, frames: number) {
  if (goal.steps?.gait) return runningStep(goal, frame, frames)
  const { first, count, march } = goal.steps!
  const time = (count * frame) / (frames - 1)
  const n = Math.min(count - 1, Math.floor(time))
  const moving = (n + (first === 'right' ? 1 : 0)) % 2
  const phase = time - n
  // Pick up the trailing heel early. A delayed ankle lift pulls the
  // pelvis down abruptly at the beginning and end of a long stride.
  // Sideways arcs have short strides. Keep the keys bordering a
  // fractional handover grounded so GLB interpolation preserves contact.
  const pairs = walkingPairs(goal)
  const pause = goal.arc && pairs ? count / (frames - 1) : 0.045
  const pushOff = Math.max(0.095, pause)
  const t = MathUtils.clamp((phase - pushOff) / (1 - 2 * pushOff), 0, 1)
  const rise = MathUtils.clamp((phase - pause) / (1 - 2 * pause), 0, 1)
  const arc = 1 - Math.cos(Math.PI * rise) ** (march ? 2 : 4)
  const lift = arc * (march ? 0.18 : 0.083)
  const landing = (step: number) => {
    if (step <= 0 || count === 1) return 0
    if (pairs) return (Math.ceil(step / 2) * 2) / count
    return Math.min(1, step / (count - 1))
  }
  const swing = MathUtils.smoothstep(t, 0, 1)
  const foot = MathUtils.lerp(landing(n - 1), landing(n + 1), swing)
  const support = landing(n)
  // Start and stop at rest. During the middle strides the pelvis glides
  // at constant speed as the swing leg passes the planted foot.
  const straight = n === 0 ? 0.5 * time * time : n === count - 1 ? count - 1 - 0.5 * (count - time) ** 2 : time - 0.5
  const pair = Math.floor(n / 2)
  const root = pairs
    ? (2 * (pair + MathUtils.smoothstep(time, 2 * pair, 2 * pair + 2))) / count
    : count === 1
      ? 0
      : straight / (count - 1)
  const stride = Math.cos(Math.PI * phase) * MathUtils.smoothstep(Math.min(time, count - time), 0, 0.72)
  const forward = goal.arc ? (pairs ? 0 : 1) : Math.cos(goal.bearing ?? 0)
  const arm = march ? -0.48 * Math.sin(phase * Math.PI) : 0.38 * stride * forward
  return {
    moving,
    lift,
    supportLift: 0,
    supportRoll: 0,
    clearance: 0,
    drop: 0,
    strength: 0,
    foot,
    support,
    root,
    arm,
    weight: Math.sin(Math.PI * phase) ** 2,
    roll: 0.22 * forward * arc * Math.sin(2 * Math.PI * t)
  }
}

const up = new Vector3(0, 1, 0)

// Place each ankle at its own measured rest offset from the path. Turn its
// entire foot only during the swing. Solve both legs against one pelvis
// height so the support foot stays put even on a short or asymmetric rig.
export function fitSteps(
  goal: Goal,
  bones: Object3D[],
  positions: Float32Array,
  rotations: Float32Array[],
  start: number,
  end: number,
  scale: number,
  clearance: Float32Array,
  contacts: Uint8Array,
  stance: Float32Array[],
  anchor: Vector3,
  facing: Quaternion
) {
  const turn = goal.turn ?? 0
  const path = new Vector3(Math.sin(goal.bearing ?? 0), 0, Math.cos(goal.bearing ?? 0))
    .applyQuaternion(facing)
    .multiplyScalar((goal.metres ?? 0) / scale)
  // Evaluate the centreline independently under each ankle and the
  // pelvis. A planted foot keeps one tangent and position as the body
  // turns above it, with the outer foot tracing a longer stride.
  const along = (progress: number) => {
    if (!goal.arc) return path.clone().multiplyScalar(progress)
    const { x, z } = arcPoint(goal.arc, turn, progress)
    return new Vector3(x / scale, 0, z / scale).applyQuaternion(facing)
  }
  const frames = Array.from({ length: end - start }, (_, i) => {
    const frame = start + i
    const step = stepAt(goal, frame - start, end - start)
    const heading = new Quaternion().setFromAxisAngle(up, turn * step.root).multiply(facing)
    heading.clone().multiply(bones[0].quaternion).toArray(stance[0])
    rotations[0].set(stance[0], 4 * frame)
    const legs = [0, 1].map((side) => legAt(bones, stance, anchor, 0, side))
    const support = legs[1 - step.moving]
    const axis = new Vector3(1, 0, 0).applyQuaternion(heading)
    const width = support.ankle.clone().sub(anchor).dot(axis)
    const sway = goal.arc ? (walkingPairs(goal) ? 0 : 0.009 / scale) : 0.063
    const weight = MathUtils.clamp(width * 0.55, -sway, sway)
    const offset = along(step.root).addScaledVector(axis, weight * step.weight)
    let drop = step.drop / scale
    for (const [side, leg] of legs.entries()) {
      const moving = step.moving === side
      const progress = moving ? step.foot : step.support
      const rotate = new Quaternion().setFromAxisAngle(up, (progress - step.root) * turn)
      leg.shift
        .copy(leg.ankle)
        .sub(anchor)
        .applyQuaternion(rotate)
        .add(anchor)
        .add(along(progress))
        .sub(leg.ankle)
        .sub(offset)
      leg.foot.premultiply(rotate)
      const lift = moving ? step.lift : step.supportLift
      if (lift > 0) {
        leg.shift.y += lift / scale
        leg.foot.premultiply(new Quaternion().setFromAxisAngle(axis, moving ? step.roll : step.supportRoll))
      }
      const index = frame * 4 + side * 2
      contacts.fill(step.clearance > 0 || lift > 1e-6 ? 0 : fixedContact, index, index + 2)
      const ray = leg.ankle.clone().add(leg.shift).sub(leg.hip)
      const reach = leg.upper.length() + leg.lower.length() - 0.002
      drop = Math.max(drop, -ray.y - Math.sqrt(Math.max(0, reach ** 2 - ray.x ** 2 - ray.z ** 2)))
    }
    const settle = MathUtils.smoothstep(Math.min(frame - start, end - 1 - frame), 0, 3)
    drop = Math.max(drop, (0.012 / scale) * settle)
    return { legs, step, offset, drop }
  })
  // Anticipate the full reach of both legs. A sharp peak in the required
  // drop makes the knee snap straight, causing the support foot to slide
  // between adjacent glTF keys even when each key is exactly planted.
  for (const [i, { legs, step, offset }] of frames.entries()) {
    const frame = start + i
    let drop = 0
    for (let j = Math.max(0, i - 5); j < Math.min(i + 6, frames.length); j++) {
      drop = Math.max(drop, frames[j].drop - (0.008 * (i - j) ** 2) / scale)
    }
    const root = anchor.clone().add(offset)
    root.y -= drop
    root.toArray(positions, frame * 3)
    clearance[frame] = step.clearance / scale
    if (step.strength || goal.arc) {
      // Lean into a bend according to centripetal acceleration. Fade in
      // and out near stops while keeping the gaze near the horizon.
      const strength = step.strength || MathUtils.smoothstep(Math.min(i, frames.length - 1 - i), 0, 5)
      const span = frames[Math.min(frames.length - 1, i + 1)].step.root - frames[Math.max(0, i - 1)].step.root
      const speed = 10 * span * (goal.arc?.length ?? 0)
      const angle = goal.arc ? Math.min(0.26, Math.atan2(speed * speed, 9.81 * goal.arc.radius)) : 0
      const bank = goal.arc?.facing === 'tangent' ? -Math.sign(turn) * angle : 0
      const drive = goal.steps?.gait === 'run' ? 0.18 : goal.steps?.gait === 'jog' ? 0.11 : 0.04
      const pitch = drive + (goal.arc?.facing === 'inward' ? angle : goal.arc?.facing === 'outward' ? -angle : 0)
      const twist = (step.moving === 0 ? -1 : 1) * 0.19 * step.arm
      for (const joint of [3, 6, 9, 12]) {
        const tilt = joint === 3 ? pitch : joint === 12 ? -0.8 * pitch : 0
        const turn = joint === 3 ? 0 : joint === 12 ? -0.65 * twist : 0.5 * twist
        const lean = joint === 3 ? bank * 0.65 : joint === 6 ? bank * 0.35 : joint === 12 ? -bank * 0.7 : 0
        const q = new Quaternion().setFromEuler(new Euler(tilt, turn, lean, 'YXZ')).multiply(bones[joint].quaternion)
        new Quaternion()
          .fromArray(rotations[joint], frame * 4)
          .slerp(q, 0.76 * strength)
          .normalize()
          .toArray(rotations[joint], frame * 4)
      }
    }
    for (const [side, leg] of legs.entries()) {
      // Use the knee plane of the actual moving foot, including on pivots.
      const direction = new Vector3(side === 0 ? 0.08 : -0.08, 0, 1)
        .applyQuaternion(facing)
        .applyAxisAngle(up, turn * (side === step.moving ? step.foot : step.support))
      for (const joint of [1, 4, 7]) rotations[joint + side].set(stance[joint + side], frame * 4)
      solveLeg(leg, drop, rotations, frame, side, direction)
    }
  }
}
