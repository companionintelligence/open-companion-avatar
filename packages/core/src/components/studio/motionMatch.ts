import { motionQuality } from '@ci-avatar/creator/acting'
import { jumpAt } from './motionJump'
import { arcPoint } from './motionArc'
import { stepAt } from './motionSteps'
import { strikeAt } from './motionStrike'
import { armAt } from './motionArms'
import { turning, yaw } from './trajectory'
import { verticalProfile } from './motionVertical'
import type { Performance } from './motionInference'

// Reserve one second per action. Only split on explicit ordering words, so e.g.
// "walk and wave" still asks the model for simultaneous actions.
export function instructions(prompt: string) {
  const input = prompt
    .trim()
    .replace(/^(?:first|begin by|start by)\b[,: ]*/i, '')
    .replace(/^after\s+([^,;]+),\s*/i, '$1 then ')
  return input
    .split(
      /\s*(?:[,.]?\s*\b(?:and then|then|followed by|after that|and finally|and lastly)\b[, ]*|[,.;]\s*(?:and\s+)?(?:next|finally|lastly)\b[, ]*|;)\s*/i
    )
    .flatMap((part) => {
      // In “wave after bowing” the clause on the right plays first.
      // Keep unmarked phrases such as “walk after a friend” intact.
      const relation = part.match(/^(.+?)\s+(after|before)\s+((?:\w+ing|a (?:bow|jump|wave|kick|punch))\b.*)$/i)
      if (!relation) return [part]
      return relation[2].toLowerCase() === 'after' ? [relation[3], relation[1]] : [relation[1], relation[3]]
    })
    .map((part) => part.trim())
    .filter(Boolean)
}

const clamp = (x: number) => Math.min(1, Math.max(0, x))

// Rate the realized trajectories in metres, relative to the pelvis as it moves.
// Unknown actions rely on the model. Confidence alone favors low-motion samples.
function score(prompt: string, motion: Performance, start: number, end: number) {
  const text = prompt.toLowerCase()
  const { joints } = motion
  const goal = motion.goals[motion.starts.indexOf(start)]
  const at = (f: number, j: number, axis: number) => joints[(f * 22 + j) * 3 + axis]
  const dx = at(end - 1, 0, 0) - at(start, 0, 0),
    dz = at(end - 1, 0, 2) - at(start, 0, 2)
  const reach = [0, 0],
    arc = [0, 0],
    kicks = [0, 0]
  const { arc: turn, heading } = turning(motion, start, end)
  let strikeFit = 0,
    strikeWeight = 0
  let armFit = 0,
    armWeight = 0,
    stepFit = 0,
    stepWeight = 0,
    pathFit = 0
  let jumpFit = 0,
    jumpWeight = 0
  let gap = 2,
    minHeight = 2,
    jump = 0,
    span = 0,
    spread = 0,
    run = 0,
    slide = 0,
    verticalFit = 0,
    verticalWeight = 0
  for (let f = start; f < end; f++) {
    const y = at(f, 0, 1)
    if (goal.steps) {
      // Compare the moving ankle and toe to the supporting side, so
      // different source heights don't mask the lead foot or cadence.
      const step = stepAt(goal, f - start, end - start)
      if (goal.arc) {
        // A stationary spin or a shortcut along the chord can share a
        // curve's endpoints. Check position and tangent at every sample.
        const { x, z, angle } = arcPoint(goal.arc, goal.turn!, step.root)
        const dx = at(f, 0, 0) - at(start, 0, 0),
          dz = at(f, 0, 2) - at(start, 0, 2)
        const across = dx * Math.cos(heading) - dz * Math.sin(heading)
        const ahead = dz * Math.cos(heading) + dx * Math.sin(heading)
        const i = f * 88,
          r = motion.rotations
        const actual = yaw(r[i], r[i + 1], r[i + 2], r[i + 3])
        const distance = Math.hypot(across - x, ahead - z)
        pathFit += 0.7 * (1 - clamp(distance / goal.arc.radius)) + 0.15 * (1 + Math.cos(actual - heading - angle))
      }
      const rise = (joint: number) => at(f, joint + step.moving, 1) - at(f, joint + 1 - step.moving, 1)
      const actual = (rise(7) + rise(10)) * 0.5
      const weight = 0.25 + step.weight
      const expected = step.lift - step.supportLift
      stepFit += weight * (1 - clamp(Math.abs(actual - expected) / Math.max(0.055, Math.abs(expected))))
      stepWeight += weight
      if (goal.steps.gait) {
        const y = Math.min(at(f, 7, 1) - 0.08, at(f, 8, 1) - 0.08, at(f, 10, 1) - 0.025, at(f, 11, 1) - 0.025)
        const flight = step.clearance > 0
        const landing = motion.contacts.subarray(f * 4, f * 4 + 4).some(Boolean)
        stepFit +=
          0.35 * (1 - clamp(Math.abs(Math.max(0, y) - step.clearance) / 0.04)) + 0.25 * Number(landing !== flight)
        stepWeight += 0.6
      }
    }
    if (goal.arms) {
      // Rate each active wrist relative to its own shoulder at that instant.
      // A matching peak on the wrong side or in the wrong half is insufficient.
      const base = f * 88
      const r = motion.rotations
      const facing = yaw(r[base], r[base + 1], r[base + 2], r[base + 3])
      const sin = Math.sin(facing),
        cos = Math.cos(facing)
      for (const cue of goal.arms) {
        const beat = armAt(cue, f - start, end - start, motion.fps)
        if (!beat || !beat.blend) continue
        const joint = cue.side === 'left' ? 16 : 17
        const length = (i: number) => Math.hypot(...[0, 1, 2].map((axis) => at(f, i + 2, axis) - at(f, i, axis)))
        const span = Math.max(0.01, length(joint) + length(joint + 2))
        const axis = (i: number) => (at(f, joint + 4, i) - at(f, joint, i)) / span
        const x = axis(0),
          z = axis(2),
          target = beat.offset
        const error = Math.hypot(x * cos - z * sin - target.x, axis(1) - target.y, x * sin + z * cos - target.z)
        const weight = beat.blend * (1 + 2 * beat.extend)
        armFit += weight * (1 - clamp(error / 1.5))
        armWeight += weight
      }
    }
    if (goal.strike) {
      // Compare each reach in the performer's forward direction. Timing,
      // handedness and retraction matter, including between alternating hits.
      const { side, extend, chamber, blend, guard, forward } = strikeAt(goal.strike, f - start, end - start, motion.fps)
      const kick = goal.strike.action === 'kick'
      const extent = (side: number) => {
        const a = (kick ? 1 : 16) + side,
          b = a + (kick ? 3 : 2),
          c = b + (kick ? 3 : 2)
        const length = (i: number, j: number) => Math.hypot(...[0, 1, 2].map((axis) => at(f, j, axis) - at(f, i, axis)))
        const x = at(f, c, 0) - at(f, a, 0),
          z = at(f, c, 2) - at(f, a, 2)
        return (x * Math.sin(heading) + z * Math.cos(heading)) / Math.max(0.01, length(a, b) + length(b, c))
      }
      const target = kick ? chamber * forward : forward
      const weight = blend * (1 + 4 * extend)
      strikeFit +=
        weight * (1 - clamp(Math.abs(target - extent(side)) + 0.6 * Math.max(0, extent(1 - side) - guard - 0.15)))
      strikeWeight += weight
    }
    if (goal.jump) {
      // Distinguish a jump from sliding forward during takeoff or turning
      // after landing. Both can have the same peak and endpoints.
      const beat = jumpAt(goal, f - start, end - start, motion.fps)
      const offset = Math.hypot(
        at(f, 0, 0) - at(start, 0, 0) - beat.x * Math.cos(heading) - beat.z * Math.sin(heading),
        at(f, 0, 2) - at(start, 0, 2) - beat.z * Math.cos(heading) + beat.x * Math.sin(heading)
      )
      const r = motion.rotations,
        i = f * 88
      const angle = yaw(r[i], r[i + 1], r[i + 2], r[i + 3]) - heading - beat.turn
      const weight = 1 + (3 * beat.height) / goal.jump.metres
      const feet = [0, 1].map((side) => Math.max(0, Math.min(at(f, 10 + side, 1) - 0.025, at(f, 7 + side, 1) - 0.08)))
      for (const foot of feet) {
        verticalFit += weight * (1 - clamp(Math.abs(foot - beat.height) / goal.jump.metres))
        verticalWeight += weight
      }
      jumpFit += weight * (0.7 * (1 - clamp(offset / Math.max(0.2, goal.jump.distance))) + 0.15 * (1 + Math.cos(angle)))
      jumpWeight += weight
    }
    if (goal.vertical) {
      // Compare the entire action with the requested cadence. One high
      // jump should not outscore two well-timed jumps of the right height.
      const { height, bend } = verticalProfile(goal.vertical, f - start, end - start, motion.fps)
      const airborne = goal.vertical.action === 'jump'
      const expected = airborne ? height : bend
      const actual = airborne
        ? Math.max(0, Math.min(at(f, 10, 1), at(f, 11, 1), at(f, 7, 1) - 0.055, at(f, 8, 1) - 0.055) - 0.025)
        : Math.max(0, 0.94 - y)
      const weight = 1 + (3 * expected) / goal.vertical.metres
      verticalFit += weight * (1 - clamp(Math.abs(expected - actual) / goal.vertical.metres))
      verticalWeight += weight
    }
    minHeight = Math.min(minHeight, y)
    jump = Math.max(jump, Math.min(at(f, 10, 1), at(f, 11, 1)))
    span = Math.max(span, Math.abs(at(f, 10, 0) - at(f, 11, 0)))
    gap = Math.min(gap, Math.hypot(...[0, 1, 2].map((axis) => at(f, 20, axis) - at(f, 21, axis))))
    for (let i = 0; i < 2; i++) {
      reach[i] = Math.max(reach[i], at(f, 20 + i, 1) - y)
      const x = at(f, 20 + i, 0) - at(f, 0, 0),
        z = at(f, 20 + i, 2) - at(f, 0, 2)
      spread += clamp((Math.hypot(x, z) - 0.36) / 0.32) + clamp((at(f, 20 + i, 1) - y - 0.12) / 0.35)
      kicks[i] = Math.max(kicks[i], at(f, 7 + i, 1))
      if (f > start) {
        const distance = (j: number) => Math.hypot(...[0, 1, 2].map((axis) => at(f, j, axis) - at(f - 1, j, axis)))
        arc[i] += distance(20 + i)
        const toe = 4 * f + i * 2 + 1
        if (motion.contacts[toe] && motion.contacts[toe - 4]) slide += distance(10 + i)
      }
    }
    if (f > start) run += Math.hypot(at(f, 0, 0) - at(f - 1, 0, 0), at(f, 0, 2) - at(f - 1, 0, 2))
  }
  const cues: number[] = []
  if (goal.relaxed && !goal.arms) cues.push(1 - clamp(spread / (2 * (end - start))))
  if (goal.arc) cues.push(pathFit / (end - start))
  if (jumpWeight) cues.push(jumpFit / jumpWeight)
  if (goal.turn !== undefined) cues.push(1 - clamp(Math.abs(turn - goal.turn) / Math.PI))
  const forward = dz * Math.cos(heading) + dx * Math.sin(heading)
  const lateral = dx * Math.cos(heading) - dz * Math.sin(heading)
  if (goal.metres !== undefined) {
    const bearing = goal.bearing ?? 0
    const error = Math.hypot(forward - goal.metres * Math.cos(bearing), lateral - goal.metres * Math.sin(bearing))
    cues.push(1 - clamp(error / Math.max(0.45, goal.metres)))
  }
  const arm = /\b(arms?|hands?|waves?|waving|reaches|punch\w*)\b/.test(text)
  const left = /\bleft\b/.test(text),
    right = /\bright\b/.test(text)
  const side = left ? 0 : 1
  const both = /\b(both|arms|hands|jumping jacks?)\b/.test(text)
  if (stepWeight) cues.push(stepFit / stepWeight)
  if (armWeight) cues.push(armFit / armWeight)
  if (strikeWeight) cues.push(strikeFit / strikeWeight)
  else if (!armWeight && arm && left !== right && !both) {
    cues.push(clamp(0.5 + (reach[side] - reach[1 - side]) * 0.65 + (arc[side] - arc[1 - side]) * 0.3))
  }
  if ((!armWeight && arm && /\b(rais\w*|above|overhead|up|wav\w*)\b/.test(text)) || /jumping jacks?/.test(text)) {
    const height = both ? Math.min(...reach) : left !== right ? reach[side] : Math.max(...reach)
    cues.push(clamp((height - 0.3) / 0.65))
  }
  if (/\bclap\w*/.test(text)) cues.push(clamp((0.46 - gap) / 0.35))
  if (!goal.strike && /\b(kick\w*)/.test(text))
    cues.push(clamp(((left !== right ? kicks[side] : Math.max(...kicks)) - 0.15) / 0.6))
  if (verticalWeight) cues.push(verticalFit / verticalWeight)
  else {
    if (/\b(squat\w*|kneel\w*|sit\w*|crouch\w*|bends? down)\b/.test(text)) cues.push(clamp((0.91 - minHeight) / 0.43))
    if (/\b(jump\w*|hop\w*|leap\w*)\b/.test(text)) cues.push(clamp(jump / 0.17))
  }
  if (/jumping jacks?/.test(text)) cues.push(clamp((span - 0.35) / 0.5))
  if (goal.metres === undefined && /\b(walk\w*|run\w*|jog\w*|steps?|sidestep\w*|strafe\w*)\b/.test(text)) {
    const distance = (end - start) / motion.fps
    const stride = /\b(run\w*|jog\w*)/.test(text) ? 1.8 : 0.9
    cues.push(clamp(run / (distance * stride)))
    if (/backward|backs? up/.test(text)) cues.push(clamp(-forward / Math.max(0.3, run)))
    else if (/forward|straight ahead/.test(text)) cues.push(clamp(forward / Math.max(0.3, run)))
    else if (!arm && left !== right && !/turn/.test(text))
      cues.push(clamp((left ? lateral : -lateral) / Math.max(0.25, run)))
  }
  return (
    (cues.length ? cues.reduce((s, c) => s + c, 0) / cues.length : 0) -
    0.07 * clamp((slide / Math.max(0.1, end - start)) * 100)
  )
}

// The generator has no fingers or palm normals. Keep a compact action marker
// for the target rig, without retaining the user's text in the generated take.
export function waveHand(text: string, joints: Float32Array, start: number, end: number) {
  if (!/\b(waves?|waving)\b/i.test(text) || /\b(flag|wand|arms|sword|without|water|ocean)\b/i.test(text)) return 'none'
  const cue = text
    .split(/\b(?:and|while|as)\b|,/i)
    .filter((c) => /\b(waves?|waving)\b/i.test(c))
    .join(' ')
  if (/\b(both|hands)\b/i.test(cue) || (/\bleft\b/i.test(cue) && /\bright\b/i.test(cue))) return 'both'
  if (/\bleft\b/i.test(cue)) return 'left'
  if (/\bright\b/i.test(cue)) return 'right'
  const reach = (joint: number) => {
    let peak = -Infinity
    for (let f = start; f < end; f++) peak = Math.max(peak, joints[(f * 22 + joint) * 3 + 1] - joints[f * 66 + 1])
    return peak
  }
  return reach(20) > reach(21) ? 'left' : 'right'
}

export function matchMotion(parts: string[], take: Performance) {
  const fit = parts.reduce((s, part, i) => s + score(part, take, take.starts[i], take.starts[i + 1]), 0) / parts.length
  return fit + 0.09 * take.confidence + 0.15 * motionQuality(take.joints,take.contacts)
}
