import { MathUtils, Quaternion, Vector3, type Object3D } from 'three'
import { fixedContact, legAt, solveLeg } from './motionFeet'
import type { Performance } from './motionInference'
import type { Goal } from './motionPlan'
import { yaw } from './trajectory'
import { fitJump } from './motionJump'
import { fitSteps } from './motionSteps'
import { strikeAt } from './motionStrike'

type Vertical = NonNullable<Goal['vertical']>

// Synchronize each apex with an actual key. Flight follows y=h−gt²/2
// around it. Knees load before launch, tuck in flight and absorb landing.
export function verticalProfile(goal: Vertical, frame: number, frames: number, fps: number) {
  const span = (frames - 1) / goal.count
  const index = Math.min(goal.count - 1, Math.floor(frame / span))
  const middle = Math.round((index + 0.5) * span)
  const elapsed = Math.abs(frame - middle) / fps
  const half = (frame < middle ? middle - index * span : (index + 1) * span - middle) / fps
  if (goal.action === 'squat') {
    const phase = Math.min(1, elapsed / half)
    return { height: 0, bend: goal.metres * (0.5 + 0.5 * Math.cos(Math.PI * phase)) }
  }
  const airborne = Math.sqrt((2 * goal.metres) / 9.81)
  const height = Math.max(0, goal.metres - 4.905 * elapsed * elapsed)
  if (height > 0) return { height, bend: height * 0.22 }
  const load = Math.min(0.45, half - airborne)
  const t = MathUtils.clamp((elapsed - airborne) / load, 0, 1)
  const bend = Math.min(0.21, 0.09 + goal.metres * 0.35) * Math.sin(Math.PI * t) ** 2
  return { height, bend }
}

export function stanceTarget(goal: Goal) {
  return (
    goal.steps ??
    goal.jump ??
    goal.vertical ??
    (goal.strike?.action === 'kick' ? goal.strike : goal.planted ? { count: 1 } : undefined)
  )
}

// The model provides the upper-body motion. Fit jumps, squats and kicks
// from the avatar's bind pose. Moving the pelvis back on a squat keeps
// the knees over the toes. All requested distances are in world metres.
export function fitStance(
  motion: Performance,
  bones: Object3D[],
  positions: Float32Array,
  rotations: Float32Array[],
  scale: number,
  clearance: Float32Array
) {
  const contacts = motion.contacts.slice()
  const up = new Vector3(0, 1, 0),
    across = new Vector3(1, 0, 0)
  for (const [i, goal] of motion.goals.entries()) {
    const target = stanceTarget(goal)
    if (!target) continue
    const start = motion.starts[i],
      end = motion.starts[i + 1]
    const q = new Quaternion().fromArray(rotations[0], start * 4)
    const facing = new Quaternion().setFromAxisAngle(up, yaw(q.x, q.y, q.z, q.w))
    const forward = new Vector3(0, 0, 1).applyQuaternion(facing)
    const lateral = across.clone().applyQuaternion(facing)
    const knees = [0.12, -0.12].map((side) => new Vector3(side, 0, 1).applyQuaternion(facing))
    const anchor = new Vector3().fromArray(positions, 3 * start)
    anchor.y = bones[0].position.y
    const stance = bones.map((bone) => Float32Array.from(bone.quaternion.toArray()))
    facing.clone().multiply(bones[0].quaternion).toArray(stance[0])
    const solved = stance.map((v) => v.slice())
    const support = [0, 1].map((side) => {
      const leg = legAt(bones, stance, anchor, 0, side)
      const balance = leg.ankle.sub(anchor).dot(lateral)
      const limit = 0.18 * (leg.upper.length() + leg.lower.length())
      return MathUtils.clamp(0.87 * balance, -limit, limit)
    })
    // Finish the last generated step *before* the measured action starts.
    // A generated squat can already be deep at frame zero. Cross-fading it
    // inside a prescribed squat would produce a spurious extra dip. Ease
    // the legs in the adjacent free segment, preserving its travel and yaw.
    const legs = [0, 1, 2, 4, 5, 7, 8]
    const settle = (neighbor: number, boundary: number, direction: number) => {
      if (!motion.goals[neighbor] || stanceTarget(motion.goals[neighbor])) return
      const frames = Math.min(
        Math.round(0.3 * motion.fps),
        Math.floor((motion.starts[neighbor + 1] - motion.starts[neighbor]) / 3)
      )
      const neutral = new Quaternion()
      for (let step = 1; step < frames; step++) {
        const f = boundary + direction * step
        const weight = 1 - MathUtils.smoothstep(step, 0, frames)
        clearance[f] *= 1 - weight
        for (const joint of legs) {
          q.fromArray(rotations[joint], f * 4)
          if (joint === 0) neutral.setFromAxisAngle(up, yaw(q.x, q.y, q.z, q.w)).multiply(bones[0].quaternion)
          else neutral.copy(bones[joint].quaternion)
          q.slerp(neutral, weight)
            .normalize()
            .toArray(rotations[joint], f * 4)
        }
      }
    }
    settle(i - 1, start, -1)
    settle(i + 1, end - 1, 1)
    if ('distance' in target) {
      fitJump(
        goal,
        bones,
        positions,
        rotations,
        start,
        end,
        motion.fps,
        scale,
        clearance,
        contacts,
        stance,
        anchor,
        facing
      )
      continue
    }
    if (goal.steps) {
      fitSteps(goal, bones, positions, rotations, start, end, scale, clearance, contacts, stance, anchor, facing)
      continue
    }
    for (let f = start; f < end; f++) {
      const strike = 'side' in target ? strikeAt(target, f - start, end - start, motion.fps) : undefined
      const { height, bend } =
        'metres' in target
          ? verticalProfile(target, f - start, end - start, motion.fps)
          : { height: 0, bend: 0.034 * (strike?.chamber ?? 0) }
      const drop = bend / scale
      // Transfer weight toward the supporting foot before lifting the other.
      const offset = strike
        ? lateral.clone().multiplyScalar(support[1 - strike.side] * strike.chamber)
        : forward.clone().multiplyScalar(-drop * 0.5)
      const blend = MathUtils.smoothstep(
        Math.min(
          i && !stanceTarget(motion.goals[i - 1]) ? f - start : Infinity,
          end < motion.frames && !stanceTarget(motion.goals[i + 1]) ? end - 1 - f : Infinity
        ),
        0,
        Math.min(0.23 * motion.fps, ((end - start) * 0.2) / target.count)
      )
      clearance[f] = height / scale
      // Mark the planted stance separately from model-estimated contacts.
      contacts.fill(height > 0 ? 0 : fixedContact, 4 * f, 4 * f + 4)
      const root = anchor.clone().add(offset)
      root.y += height / scale - drop
      root.toArray(positions, f * 3)
      if (drop > 1e-6) {
        for (const side of [0, 1]) {
          const leg = legAt(bones, stance, anchor, 0, side)
          leg.shift.copy(offset).negate()
          if (strike && strike.side === side) {
            // Bring the knee forward while the foot is still low. Extend
            // toward the target without locking the knee at full reach.
            const { extend, chamber } = strike
            const ray = leg.ankle.clone().sub(leg.hip).add(leg.shift)
            ray.y += drop
            const aim = new Vector3(side === 0 ? 0.045 : -0.045, -0.54 + 0.42 * extend, strike.forward)
              .multiplyScalar(leg.upper.length() + leg.lower.length())
              .applyQuaternion(facing)
            leg.shift.addScaledVector(aim.sub(ray), chamber)
            // Raise the toes at contact and point them down on withdrawal.
            leg.foot.premultiply(new Quaternion().setFromAxisAngle(lateral, chamber * (0.18 - 0.65 * extend)))
            contacts.fill(0, f * 4 + side * 2, f * 4 + side * 2 + 2)
          }
          solveLeg(leg, drop, solved, 0, side, knees[side])
        }
      }
      const desired = drop > 1e-6 ? solved : stance
      const mix = (joint: number, q: Quaternion, strength: number) =>
        new Quaternion()
          .fromArray(rotations[joint], f * 4)
          .slerp(q, strength)
          .normalize()
          .toArray(rotations[joint], f * 4)
      for (const joint of legs) rotations[joint].set(desired[joint], f * 4)
      if (goal.planted) continue
      const tilt = strike ? -0.14 * strike.chamber : Math.min(0.48, bend * 1.8)
      for (const j of [3, 6, 9, 12]) {
        const angle = tilt * (j === 3 ? 1 : j === 12 ? -0.74 : 0)
        mix(j, q.setFromAxisAngle(across, angle).multiply(bones[j].quaternion), 0.75 * blend)
      }
    }
  }
  return contacts
}
