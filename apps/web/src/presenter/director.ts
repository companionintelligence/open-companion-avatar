import type { Object3D, Vector3 } from 'three'
import type { createContactRig } from '@ci-avatar/core/components/duet'
import type { PresenterSession } from './session'
import type { Presentation, Focus } from './presenceFraming'
import { speechStress } from './speechStress'

const selections = new WeakMap<PresenterSession, { target: Focus; at: number; inReply: boolean }>()

/** A scene selection is local to this conversation and never sent as prompt text. */
export function focusPresenter(session: PresenterSession, target: Focus) {
  selections.set(session, {
    target,
    at: performance.now(),
    inReply: session.phase === 'Thinking' || session.phase === 'Speaking',
  })
}

type Speech = ReturnType<PresenterSession['speech']>['actions']
type Marks = ReturnType<Speech['getSpeechTimings']>
type Exhibit = Exclude<Focus, 'visitor'>
type Beat = {
  at: number
  end: number
  exhibit?: Exhibit
  side: number
  question: boolean
  strength?: number
  estimatedAt?: number
}

// Screen coordinates looking towards a front-facing presenter.
const sideOf = (exhibit: Exhibit) => (exhibit === 'tape' ? 1 : -1)
const exhibitFor = (word: string): Exhibit | undefined => {
  if (/^(tapes?|reels?|drives?|archive)$/.test(word)) return 'tape'
  if (/^(mainframes?|computer|terminals?|console|keyboard|screen|monitor)$/.test(word)) return 'console'
}

const smooth = (n: number) => {
  const t = Math.min(1, Math.max(0, n))
  return t * t * (3 - 2 * t)
}

// One deliberate accent per TTS breath. A named object wins, otherwise stress an
// informative word. The estimate is only for voices missing word boundaries.
function plan(text: string, duration: number, marks: Marks): Beat {
  const timed =
    Array.isArray(marks?.words) &&
    marks.words.length > 0 &&
    marks.words.length === marks.wtimes?.length &&
    marks.words.every((word, i) => {
      const start = marks.wtimes[i]
      return (
        typeof word === 'string' &&
        Number.isFinite(start) &&
        start >= 0 &&
        start < duration * 1000 &&
        (!i || start >= marks.wtimes[i - 1])
      )
    })
  const words = timed ? marks.words : text.trim().split(/\s+/u)
  let score = -1
  let at = duration * 0.44
  let exhibit: Exhibit | undefined
  for (const [i, raw] of words.entries()) {
    const word = raw.toLowerCase().replace(/[^a-z0-9]/g, '')
    const target = exhibitFor(word)
    const rank = target ? 20 : Math.min(10, word.length) + (i ? 1 : 0)
    if (rank <= score) continue
    score = rank
    exhibit = target
    const width = timed ? marks.wdurations?.[i] : 0
    at = timed
      ? (marks.wtimes[i] + (Number.isFinite(width) ? Math.min(180, Math.max(0, width * 0.4)) : 80)) / 1000
      : (duration * (i + 0.5)) / words.length
  }
  return {
    at: Math.max(Math.min(0.4, duration * 0.45), Math.min(at, duration - 0.32)),
    end: duration,
    exhibit,
    side: exhibit ? sideOf(exhibit) : (marks?.revision ?? 1) % 2 ? -1 : 1,
    question: text.trimEnd().endsWith('?'),
  }
}

// Compute once from the exact reply samples scheduled by Web Audio. A hand
// already in motion is never retargeted. Keep pointing aligned to the prop
// even if the speaker is quiet or a neighbouring word has the loudest vowel.
export function planSpeechBeat(text: string, raw: Int16Array, marks: Marks, previousPeak = -Infinity): Beat {
  const duration = raw.length / 24000
  const beat = plan(text, duration, marks)
  const stress = speechStress(raw, beat.at, Math.min(0.4, duration * 0.45), duration - 0.32)
  const at = stress?.at ?? beat.at
  const spacing = smooth((at - previousPeak - 0.5) / 0.42)
  return { ...beat, estimatedAt: beat.at, at, strength: (stress?.strength ?? 0) * spacing }
}

const rest = { pitch: 0, yaw: 0, roll: 0, gaze: 0, lean: 0, indication: false, hand: 0, lift: 0 }

function perform(beat: Beat, elapsed: number) {
  const t = elapsed - beat.at
  const strength = smooth(elapsed / 0.38) * smooth((beat.end - elapsed) / 0.34)
  const emphasis = beat.strength ?? 1
  const accent = Math.exp(-((t / 0.19) ** 2)) * strength * emphasis
  const indication = !!beat.exhibit
  const eyeLead = smooth((t + 0.55) / 0.24) * smooth((0.58 - t) / 0.31) * strength
  const hand = smooth((t + 0.46) / 0.43) * smooth((0.78 - t) / 0.51) * strength
  const size = smooth((beat.end - 0.46) / 0.62)
  const side = beat.side
  // Prepare the open palm, then put the last part of its travel on the
  // vowel. A directed finger instead needs the full reach of the solver.
  const reach = indication ? 1 : emphasis * (0.82 + 0.18 * accent)
  return {
    pitch: accent * (beat.question ? -0.048 : 0.066) + (indication ? eyeLead * 0.067 : 0),
    yaw: side * eyeLead * reach * (indication ? 0.29 : 0.047),
    roll: side * hand * reach * (beat.question ? 0.059 : 0.022),
    gaze: indication ? side * eyeLead : 0,
    lean: accent * 0.013,
    indication,
    hand: side * hand * size * reach,
    lift: accent * 0.04,
  }
}

/** Evaluate the current phrase from the playback clock, with no timers or queue
 * to fall behind after an XR frame drop, gap between bursts or barge-in. */
export class InteractionDirector {
  private start = -1
  private beat?: Beat

  step(session: PresenterSession, speech: Speech, reduced: boolean) {
    const phase = session.phase
    const inReply = phase === 'Thinking' || phase === 'Speaking'
    if (reduced || (!inReply && phase !== 'Ready')) {
      this.beat = undefined
      selections.delete(session)
      return rest
    }

    // Voice tour goes straight from a click to Thinking. Keep the gesture
    // during that wait and release it if the visitor stops the request.
    const choice = selections.get(session)
    if (choice) {
      const t = (performance.now() - choice.at) / 1000
      if (inReply) choice.inReply = true
      if (t < 1.65 && (inReply || !choice.inReply)) {
        if (choice.target === 'visitor') return rest
        return perform(
          { at: 0.68, end: 1.65, exhibit: choice.target, side: sideOf(choice.target), question: false },
          t,
        )
      }
      selections.delete(session)
    }
    if (phase !== 'Speaking') return rest
    const line = speech.getCurrentSpeechInfo()
    const elapsed = line.audioContext.currentTime - line.startTime
    if (!line.text || elapsed < 0 || elapsed >= line.duration) return rest
    if (line.beat) return perform(line.beat, elapsed)
    if (!this.beat || this.start !== line.startTime) {
      this.start = line.startTime
      this.beat = plan(line.text, line.duration, speech.getSpeechTimings())
    }
    return perform(this.beat, elapsed)
  }
}

type Cue = Parameters<ReturnType<typeof createContactRig>['apply']>[0]

/** Stage coordinates in metres become world-space targets for the contact solver. */
export function gestureAt(
  beat: ReturnType<typeof perform>,
  body: Object3D,
  reach: Vector3,
  mode: Presentation,
): Cue | undefined {
  if (!beat.hand) return
  const sign = Math.sign(beat.hand)
  const point = beat.indication
  // The console sits lower than the reel in both rooms. Leave the desk
  // props in view by indicating them from just inside their silhouettes.
  if (!point) reach.set(sign * 0.235, 1.23 + beat.lift, 0.35)
  else if (mode === 'flat') reach.set(sign * 0.207, (sign > 0 ? 1.29 : 1.235) - beat.lift * 0.55, 0.343)
  else reach.set(sign * 0.5, (sign > 0 ? 1.28 : 1.06) + beat.lift, 0.29)
  return {
    hand: sign > 0 ? 'Left' : 'Right',
    gesture: point ? 'Point' : 'HelpLift',
    target: body.localToWorld(reach).toArray(),
    progress: 0.5,
    grip: 0.1,
    weight: Math.abs(beat.hand) * 0.97,
  }
}
