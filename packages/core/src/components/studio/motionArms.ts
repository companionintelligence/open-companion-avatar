import type { HandShape, FingerKey } from './motionFingers'
import { MathUtils, Quaternion, Vector3 } from 'three'
import { strikeAt } from './motionStrike'

type Window = { edge: 'first' | 'last'; seconds?: number }
export type ArmCue = {
  action: 'punch' | 'reach' | 'wave' | 'raise' | HandShape
  direction?: 'forward' | 'left' | 'right' | 'up' | 'down'
  side: 'left' | 'right'
  count: number
  window?: Window
}

export function isHandShape(action: ArmCue['action']): action is HandShape {
  return action !== 'punch' && action !== 'reach' && action !== 'raise' && action !== 'wave'
}

type ArmBeat = {
  offset: Vector3
  blend: number
  extend: number
  swing?: number
  pitch?: number
  wrist?: Quaternion
  pose?: FingerKey
}

function present(cue: ArmCue, shape: HandShape, frame: number, frames: number, fps: number): ArmBeat {
  const sign = cue.side === 'left' ? 1 : -1
  const span = (frames - 1) / cue.count
  const beat = Math.min(cue.count - 1, Math.floor(frame / span))
  const peak = Math.round((beat + 0.5) * span)
  const half = frame < peak ? peak - beat * span : (beat + 1) * span - peak
  const pulse = 1 - MathUtils.smoothstep(Math.abs(frame - peak), Math.max(0.22 * half, half - 0.31 * fps), 0.95 * half)
  const blend = MathUtils.smoothstep(Math.min(frame, frames - 1 - frame), 0, Math.min(0.3 * fps, 0.38 * span))
  const amount = pulse * blend
  const wrist = new Quaternion()
  const xAxis = new Vector3(1, 0, 0),
    yAxis = new Vector3(0, 1, 0)
  // Present the palm beside the face, away from the head and torso.
  const offset = new Vector3(sign * 0.32, -0.08 + 0.35 * pulse, 0.42)
  if (shape === 'point') {
    const to = cue.direction
    const target =
      to === 'up'
        ? new Vector3(sign * 0.16, 0.89, 0.23)
        : to === 'down'
          ? new Vector3(sign * 0.18, -0.86, 0.26)
          : new Vector3(sign * 0.06, 0.015, 0.954)
    if (to === 'left' || to === 'right') {
      const toward = to === 'left' ? 1 : -1
      // Leave room in front of the chest when pointing across the body.
      target.set(toward * (sign === toward ? 0.92 : 0.72), 0.05, sign === toward ? 0.18 : 0.54)
      wrist.setFromAxisAngle(yAxis, (toward * Math.PI) / 2)
    }
    wrist.multiply(new Quaternion().setFromAxisAngle(xAxis, to === 'up' ? 0 : to === 'down' ? Math.PI : Math.PI / 2))
    offset.set(sign * 0.18, -0.19, 0.48).lerp(target, pulse)
  } else if (shape === 'thumbsUp' || shape === 'thumbsDown') {
    offset.set(sign * 0.09, -0.22 + 0.2 * pulse, 0.51 + 0.26 * pulse)
    wrist
      .setFromAxisAngle(xAxis, Math.PI / 2)
      .multiply(new Quaternion().setFromAxisAngle(yAxis, ((shape === 'thumbsUp' ? -sign : sign) * Math.PI) / 2))
  }
  return { offset, blend, extend: pulse, wrist, pose: { shape, amount } }
}

// Windows refer to one action, relative to its start or its end. Keep the
// gesture count independent of quantities such as "the first two seconds".
export function armWindow(line: string): { cue: string; window?: Window } {
  const match = line.match(
    /\b(?:in|during|for) (?:the )?(first|last|final|second) (half|(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?))\b/
  )
  if (!match || (match[1] === 'second' && match[2] !== 'half')) return { cue: line }
  const edge = match[1] === 'first' ? 'first' : 'last'
  return { cue: line.replace(match[0], ''), window: { edge, seconds: match[3] ? Number(match[3]) : undefined } }
}

export function armRange(cue: ArmCue, frames: number, fps: number) {
  const { window } = cue
  if (!window) return { start: 0, end: frames }
  if (window.seconds === undefined) {
    const mid = Math.round(frames / 2)
    return window.edge === 'first' ? { start: 0, end: mid } : { start: mid, end: frames }
  }
  const n = Math.round(window.seconds * fps)
  return window.edge === 'first' ? { start: 0, end: n } : { start: frames - n, end: frames }
}

export function checkArms(cues: ArmCue[], frames: number, fps: number) {
  const ranges = cues.map((c) => armRange(c, frames, fps))
  for (const [i, c] of cues.entries()) {
    const { start, end } = ranges[i]
    if (start < 0 || end > frames) throw new Error('Choose a longer action to fit the requested gesture.')
    if (end - start < c.count * fps * (c.action === 'raise' || isHandShape(c.action) ? 0.5 : 0.3))
      throw new Error('Allow more time for the ' + c.side + ' hand or request fewer repetitions.')
    for (let j = 0; j < i; j++) {
      if (cues[j].side === c.side && ranges[j].end > start && ranges[j].start < end)
        throw new Error('Separate the ' + c.side + ' hand movements with “then” or put them in different halves.')
    }
  }
}

// Target wrist positions relative to the shoulder, in units of the fitted
// arm length. The candidate scorer and the IK solver share this timeline.
export function armAt(cue: ArmCue, frame: number, frames: number, fps: number): ArmBeat | undefined {
  const { start, end } = armRange(cue, frames, fps)
  if (frame < start || frame >= end) return
  const f = frame - start,
    span = end - start
  const { action, side, count } = cue
  if (isHandShape(action)) return present(cue, action, f, span, fps)
  const sign = side === 'left' ? 1 : -1
  if (action === 'punch' || action === 'reach') {
    const beat = strikeAt({ action, side, count, alternate: false }, f, span, fps)
    const offset = reachOffset(sign, action === 'punch', beat.extend, beat.forward)
    return {
      offset,
      blend: beat.blend,
      extend: beat.extend,
      pose: action === 'punch' ? { shape: 'fist', amount: beat.blend } : undefined
    }
  }
  const lead = Math.min(0.28 * fps, (span - 1) * 0.2)
  const blend = MathUtils.smoothstep(Math.min(f, span - 1 - f), 0, lead)
  if (action === 'wave') {
    const cycle = MathUtils.clamp((f - lead) / (span - 1 - 2 * lead), 0, 1)
    const phase = cycle * count * Math.PI * 2
    const offset = new Vector3(sign * (0.48 - 0.135 * Math.sin(phase)), 0.43 + 0.035 * Math.cos(phase * 2), 0.385)
    return { offset, blend, extend: 0, swing: sign * 0.56 * Math.sin(phase - 0.12) }
  }
  // Lift along an arc instead of interpolating through the shoulder.
  const progress = (f * count) / (span - 1)
  const phase = 1 - Math.abs(2 * (progress % 1) - 1)
  const tilt = Math.PI * MathUtils.smoothstep(phase, 0, 0.84)
  const offset = new Vector3(sign * 0.25, -Math.cos(tilt), 0.1 + 0.74 * Math.sin(tilt)).setLength(0.963)
  return { offset, blend, extend: 0, pitch: Math.PI - tilt }
}

export function reachOffset(sign: number, punch: boolean, extend: number, forward: number) {
  return new Vector3(
    sign * MathUtils.lerp(punch ? -0.14 : 0.08, -0.075, extend),
    MathUtils.lerp(punch ? 0.025 : -0.81, -0.018, extend),
    forward
  )
}
