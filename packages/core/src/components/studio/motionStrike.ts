import { MathUtils } from 'three'
import type { Strike } from './motionPlan'

// Put each contact on a keyframe even for unevenly divided action lengths.
// Kicks load the knee before extension, reaches hold their target, and a
// punch retracts straight away. Left and right follow the wearer's frame.
export function strikeAt(goal: Strike, frame: number, frames: number, fps: number) {
  const span = (frames - 1) / goal.count
  const beat = Math.min(goal.count - 1, Math.floor(frame / span))
  const peak = Math.round((beat + 0.5) * span)
  const side = ((goal.side === 'right' ? 1 : 0) + (goal.alternate ? beat : 0)) % 2
  const distance = Math.abs(frame - peak)
  const half = frame < peak ? peak - beat * span : (beat + 1) * span - peak
  const u = Math.min(1, distance / Math.max(1, half))
  const extend =
    goal.action === 'reach'
      ? 1 - MathUtils.smoothstep(u, 0.4, 0.96)
      : 1 -
        MathUtils.smoothstep(
          distance,
          0,
          Math.min(half * (goal.action === 'kick' ? 0.53 : 0.78), fps * (goal.action === 'kick' ? 0.28 : 0.24))
        )
  const chamber =
    1 - MathUtils.smoothstep(distance, Math.min(0.42 * half, 0.24 * fps), Math.min(0.95 * half, 0.61 * fps))
  const blend = MathUtils.smoothstep(Math.min(frame, frames - 1 - frame), 0, Math.min(0.24 * fps, 0.26 * span))
  // Use the same forward target for model scoring and rig-space IK.
  // Distances here are fractions of each limb's own two-segment length.
  const kick = goal.action === 'kick'
  const guard = kick ? 0 : goal.action === 'reach' ? 0.24 : 0.33
  const forward = kick ? 0.22 + 0.735 * extend : guard + (0.965 - guard) * extend
  return { side, extend, chamber, blend, guard, forward }
}
