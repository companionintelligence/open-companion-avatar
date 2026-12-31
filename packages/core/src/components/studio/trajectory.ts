import { Quaternion, Vector3, MathUtils } from 'three'
import type { Performance } from './motionInference'

const up = new Vector3(0, 1, 0)
const phase = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
export function yaw(x: number, y: number, z: number, w: number) {
  return Math.atan2(2 * (w * y + x * z), 1 - 2 * (x * x + y * y))
}

// Score the *unwrapped* pelvic turn. An entire spin ends on the same heading
// as a stationary pose, but is a different movement.
export function turning(motion: Performance, start: number, end: number) {
  return angles(motion.rotations, start, end, 88)
}

function readYaw(r: Float32Array, i: number) {
  return yaw(r[i], r[i + 1], r[i + 2], r[i + 3])
}

function angles(r: Float32Array, start: number, end: number, stride: number) {
  const heading = readYaw(r, start * stride)
  let arc = 0
  for (let f = start + 1; f < end; f++) arc += phase(readYaw(r, f * stride) - readYaw(r, (f - 1) * stride))
  return { arc, heading }
}

// Apply a smooth residual to the model's turn and distance, carrying the
// corrected heading through later actions. Work on the fitted rig *after*
// stature scaling so end points are in exported metres. Feet are locked last.
export function steer(motion: Performance, positions: Float32Array, rotations: Float32Array, scale: number) {
  const offset = new Quaternion(),
    q = new Quaternion(),
    v = new Vector3(),
    prev = new Vector3().fromArray(positions)
  let angle = 0
  const origin = prev.clone()
  for (let i = 0; i < motion.starts.length - 1; i++) {
    const start = motion.starts[i],
      end = motion.starts[i + 1] - 1
    const goal = motion.goals[i]
    const { arc, heading } = angles(rotations, start, end + 1, 4)
    // The initial facing is avatar forward. Thereafter follow the previous
    // corrected heading, without letting pelvis sway steer the next step.
    const constrained = goal.turn !== undefined || goal.bearing !== undefined || !!goal.vertical
    const initial = start ? readYaw(rotations, (start - 1) * 4) : 0
    const facing = initial + (goal.bearing ?? 0)
    let raw = heading
    const weights = [0]
    let length = 0
    for (let f = start; f <= end; f++) {
      const t = (f - start) / (end - start)
      if (constrained) {
        raw += phase(readYaw(rotations, 4 * f) - raw)
        const progress = MathUtils.smoothstep(t, 0, 1)
        const swing = MathUtils.clamp(raw - heading - arc * progress, -0.24, 0.24)
        angle = initial + (goal.turn ?? 0) * progress + swing - raw
      }
      if (angle) {
        offset.setFromAxisAngle(up, angle)
        q.fromArray(rotations, 4 * f)
          .premultiply(offset)
          .normalize()
          .toArray(rotations, 4 * f)
      }
      v.fromArray(positions, f * 3)
      const dx = v.x - prev.x,
        dz = v.z - prev.z
      prev.copy(v)
      if (f) {
        const x = positions[3 * f - 3],
          z = positions[3 * f - 1]
        const join = f === start && constrained
        positions[3 * f] = join ? x : x + dx * Math.cos(angle) + dz * Math.sin(angle)
        positions[3 * f + 2] = join ? z : z + dz * Math.cos(angle) - dx * Math.sin(angle)
      }
      if (f === start) origin.fromArray(positions, 3 * f)
      else {
        // Distribute the correction over steps, not the pauses between them.
        length += Math.hypot(dx, dz)
        weights.push(length)
      }
    }
    if (goal.metres !== undefined) {
      const metres = goal.metres / scale
      const x = origin.x + Math.sin(facing) * metres - positions[3 * end]
      const z = origin.z + Math.cos(facing) * metres - positions[3 * end + 2]
      for (let f = start + 1; f <= end; f++) {
        const t = length > 0.04 ? weights[f - start] / length : MathUtils.smoothstep(f, start, end)
        positions[3 * f] += x * t
        positions[3 * f + 2] += z * t
        if (metres && goal.relaxed && goal.bearing !== undefined) {
          // Keep lateral weight transfer, but prevent a modelled arc from
          // carrying a straight step far off its commanded line.
          const dx = positions[3 * f] - origin.x,
            dz = positions[3 * f + 2] - origin.z
          const across = dx * Math.cos(facing) - dz * Math.sin(facing)
          const limit = 0.065 / scale
          const excess = across - limit * Math.tanh(across / limit)
          positions[3 * f] -= excess * Math.cos(facing)
          positions[3 * f + 2] += excess * Math.sin(facing)
        }
        if (!metres) {
          // Allow a weight shift during a pivot without stepping out of place.
          v.fromArray(positions, f * 3)
            .sub(origin)
            .setY(0)
            .clampLength(0, 0.075)
          positions[3 * f] = origin.x + v.x
          positions[3 * f + 2] = origin.z + v.z
        }
      }
    }
  }
}
