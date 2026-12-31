import { MathUtils, Quaternion, Vector3, type Object3D } from 'three'
import type { Goal } from './motionPlan'

// A running stride starts before the previous swing foot lands. Schedule
// release and touchdown on actual 20 Hz keys. The closing foot lands
// beside its partner without another takeoff, leaving both feet at rest.
export function runningStep(goal: Goal, frame: number, frames: number) {
  const { first, count, gait } = goal.steps!
  const run = gait === 'run'
  const period = (frames - 1) / count
  const landing = (index: number) => Math.round((index * (frames - 1)) / count)
  const flight = run && period >= 6 ? 3 : 2
  // Multiply before dividing on both sides of this lookup. At a half
  // frame, a rounded period would place the foot on the floor a key early.
  const n = Math.min(count - 1, Math.ceil(((frame + 0.5) * count) / (frames - 1)) - 1)
  const moving = (n + (first === 'right' ? 1 : 0)) % 2
  const start = landing(n)
  const end = landing(n + 1)
  const release = n === count - 1 ? end : end - flight
  const phase = (frame - start) / (end - start)
  const stance = Math.min(1, (frame - start) / (release - start))
  const airborne = frame > release
  const clearance = airborne ? (4.905 * (frame - release) * (end - frame)) / 400 : 0
  const strength = MathUtils.smoothstep(Math.min(frame, frames - 1 - frame), 0, Math.min(period, 5))
  const arc = (index: number) => {
    const from = index === 1 ? 0 : landing(index - 1) - flight
    const t = (frame - from) / (landing(index) - from)
    const point = (i: number) => MathUtils.clamp(i / (count - 1), 0, 1)
    // Early heel recovery, followed by forward extension into contact.
    const pulse = Math.sin(Math.PI * t) ** 2
    const height = (run ? 0.285 : 0.192) * pulse * (1 + 0.38 * Math.cos(Math.PI * t))
    const progress = MathUtils.lerp(point(index - 2), point(index), MathUtils.smoothstep(t, 0, 1))
    const roll = pulse * (0.41 + 0.46 * Math.cos(Math.PI * t))
    return { progress, height, roll }
  }
  const next = arc(n + 1)
  const other = airborne ? arc(n + 2) : { progress: n / (count - 1), height: 0, roll: 0 }
  // Absolute elevation is applied once to the skinned floor. Here only
  // solve the relative knee tuck and heel pitch of the higher foot.
  const lower = Math.min(next.height, other.height)
  const lift = next.height - lower
  const supportLift = other.height - lower
  // Reach full speed by the first takeoff, brake after the penultimate
  // landing. The stride length is measured along the current heading.
  const time = frame / period
  const span = 1 - flight / period
  const progress =
    time < span
      ? time ** 2 / (2 * span)
      : time > count - 1
        ? count - 1 - Math.max(0, span - (time - count + 1)) ** 2 / (2 * span)
        : time - span / 2
  const load = Math.sin(Math.PI * stance) ** 2
  return {
    moving,
    foot: next.progress,
    support: other.progress,
    lift,
    supportLift,
    clearance,
    roll: Math.min(next.roll, 2.15 * lift),
    supportRoll: Math.min(other.roll, 2.15 * supportLift),
    root: progress / (count - 1),
    weight: 0.43 * load,
    drop: strength * ((run ? 0.074 : 0.055) + (run ? 0.048 : 0.033) * load),
    arm: strength * (run ? 0.69 : 0.53) * Math.cos(Math.PI * phase),
    strength
  }
}

// Aim in the *final* direction of travel. A modelled shoulder line can
// twist away from the commanded path as the support foot changes. Pump the
// upper arm opposite the landing leg and keep the elbow bent in recovery.
export function runningArms(
  bones: Object3D[],
  rest: Quaternion[],
  heading: Quaternion,
  step: ReturnType<typeof runningStep>
) {
  if (!step.strength) return
  const from = new Vector3(),
    to = new Vector3(),
    rotation = new Quaternion()
  for (const i of [16, 17, 18, 19]) {
    const upper = i < 18
    const side = i % 2
    const swing = side === step.moving ? step.arm : -step.arm
    // Close the elbow on the forward drive and open it behind the body.
    const angle = upper ? swing - 0.42 : swing * 1.24 + 1.06
    const joint = bones[i]
    const parent = joint.parent!.getWorldQuaternion(rotation)
    to.set((side === 0 ? 1 : -1) * (upper ? 0.17 : -0.12), -Math.cos(angle), Math.sin(angle))
      .normalize()
      .applyQuaternion(heading)
      .applyQuaternion(parent.invert())
    from
      .copy(bones[i + 2].position)
      .normalize()
      .applyQuaternion(rest[i])
    rotation.setFromUnitVectors(from, to).multiply(rest[i])
    joint.quaternion.slerp(rotation, step.strength * 0.975)
  }
}
