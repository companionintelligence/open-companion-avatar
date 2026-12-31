import { MathUtils, Quaternion, Vector3, type Object3D } from 'three'
import { fixedContact, legAt, solveLeg } from './motionFeet'
import type { Goal } from './motionPlan'

// A turn changes the launch direction of every later jump. The planner
// needs the net displacement to place subsequent actions. The pose solver
// and candidate scorer need the individual landings on that same route.
export function jumpPath(distance: number, bearing: number, angle: number, landed: number, travel = 0) {
  let x = 0,
    z = 0
  for (let i = 0; i < landed; i++) {
    x += distance * Math.sin(bearing + i * angle)
    z += distance * Math.cos(bearing + i * angle)
  }
  const direction = bearing + landed * angle
  return { x: x + travel * Math.sin(direction), z: z + travel * Math.cos(direction), direction }
}

// Align each apex to a 20 Hz key. During flight the hips follow a
// projectile with constant horizontal speed and a fixed knee tuck. A
// cubic joins its position and velocity to a crouch on each side. The
// soles can therefore remain planted while the body accelerates.
export function jumpAt(goal: Goal, frame: number, frames: number, fps: number) {
  const { count, metres, distance, bearing } = goal.jump!
  const angle = (goal.turn ?? 0) / count
  const span = (frames - 1) / count
  const n = Math.min(count - 1, Math.floor(frame / span))
  const time = (frame - Math.round((n + 0.5) * span)) / fps
  const air = Math.sqrt((2 * metres) / 9.81)
  const duration = Math.min(0.36, (span - 1) / (2 * fps) - air)
  const rest = MathUtils.clamp((Math.abs(time) - air) / duration, 0, 1)
  const load = 1 - MathUtils.smoothstep(rest, 0, 1)
  const tangent = duration * rest * (1 - rest) ** 2
  const height = Math.max(0, metres - 4.905 * time * time)
  const drop = (0.032 + metres * 0.045) * load + 9.81 * air * tangent
  // Start just ahead of the ankles when leaving the ground and
  // arrive behind them, braking after contact. Bound the lean for
  // short legs. The landing point itself is the full requested distance.
  const lean = Math.min(0.075, (distance * 0.045) / (2 * air + 0.09))
  const speed = (distance - 2 * lean) / (2 * air)
  const shift = lean * load - speed * tangent
  const travel = height > 0 ? 0.5 * distance + time * speed : time < 0 ? shift : distance - shift
  const phase = MathUtils.clamp(0.5 + time / (2 * air), 0, 1)
  return {
    height,
    drop,
    load,
    phase,
    rest,
    time,
    ...jumpPath(distance, bearing, angle, n, travel),
    offset: phase * distance - travel,
    turn: angle * (n + phase)
  }
}

const up = new Vector3(0, 1, 0)
const across = new Vector3(1, 0, 0)

// Turn the pelvis, both ankle targets and the knee planes together.
// The final skin pass in retarget measures the lowest sole vertex.
export function fitJump(
  goal: Goal,
  bones: Object3D[],
  positions: Float32Array,
  rotations: Float32Array[],
  start: number,
  end: number,
  fps: number,
  scale: number,
  clearance: Float32Array,
  contacts: Uint8Array,
  stance: Float32Array[],
  anchor: Vector3,
  facing: Quaternion
) {
  const q = new Quaternion()
  for (let f = start; f < end; f++) {
    const {
      height,
      drop,
      load,
      phase,
      rest,
      time,
      x,
      z,
      direction: bearing,
      offset,
      turn
    } = jumpAt(goal, f - start, end - start, fps)
    const direction = new Vector3(Math.sin(bearing), 0, Math.cos(bearing)).applyQuaternion(facing)
    const heading = new Quaternion().setFromAxisAngle(up, turn).multiply(facing)
    heading.clone().multiply(bones[0].quaternion).toArray(stance[0])
    const root = new Vector3(x / scale, 0, z / scale).applyQuaternion(facing).add(anchor)
    root.y += (height - drop) / scale
    root.toArray(positions, 3 * f)
    clearance[f] = height / scale
    contacts.fill(height > 0 ? 0 : fixedContact, 4 * f, 4 * f + 4)
    for (const i of [0, 1, 2, 4, 5, 7, 8]) rotations[i].set(stance[i], 4 * f)
    for (const side of [0, 1]) {
      const leg = legAt(bones, stance, anchor, 0, side)
      leg.shift.copy(direction).multiplyScalar(offset / scale)
      const forward = new Vector3(side === 0 ? 0.1 : -0.1, 0, 1).applyQuaternion(heading)
      solveLeg(leg, drop / scale, rotations, f, side, forward)
    }
    // Follow the measured compression with the torso. The neck
    // compensates for the forward lean while spotting the landing.
    const tilt = Math.min(0.46, 2 * drop)
    const strength = MathUtils.smoothstep(Math.min(f - start, end - 1 - f), 0, 5)
    const blend = (joint: number, weight: number) => {
      new Quaternion()
        .fromArray(rotations[joint], 4 * f)
        .slerp(q, weight * strength)
        .normalize()
        .toArray(rotations[joint], 4 * f)
    }
    for (const j of [3, 6, 9, 12]) {
      const angle = j === 3 ? tilt : j === 12 ? -0.78 * tilt : 0
      q.setFromAxisAngle(across, angle).multiply(bones[j].quaternion)
      blend(j, 0.82)
    }
    if (goal.claps || goal.raise || goal.waves) continue
    // Sweep the arms back during loading, drive both forward for takeoff,
    // then open them for balance. Leave separately cued hands to their IK.
    const swing = time < 0 ? 1.48 * load - 1.55 * Math.sin(Math.PI * rest) : load * (1.48 - 0.86 * (phase - 0.5))
    for (const side of [0, 1]) {
      if (goal.arms?.some((cue) => cue.side === (side === 0 ? 'left' : 'right'))) continue
      const parent = new Quaternion()
      for (const j of [0, 3, 6, 9, 13 + side]) parent.multiply(new Quaternion().fromArray(rotations[j], f * 4))
      for (const j of [16 + side, 18 + side]) {
        const upper = j < 18
        const angle = upper ? swing - 0.16 : swing + 0.27
        const outward = (side === 0 ? 1 : -1) * (upper ? 0.18 + phase * load * 0.38 : 0.04)
        const aim = new Vector3(outward, -Math.cos(angle), Math.sin(angle))
          .normalize()
          .applyQuaternion(heading)
          .applyQuaternion(parent.clone().invert())
        const from = bones[j + 2].position.clone().normalize().applyQuaternion(bones[j].quaternion)
        q.setFromUnitVectors(from, aim).multiply(bones[j].quaternion)
        blend(j, 0.88)
        parent.multiply(new Quaternion().fromArray(rotations[j], f * 4))
      }
    }
  }
}
