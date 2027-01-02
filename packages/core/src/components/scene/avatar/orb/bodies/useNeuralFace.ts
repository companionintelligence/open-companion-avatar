import { VISEME_TO_ARKIT } from '@ci-avatar/engine'
import { useMemo } from 'react'
import { ScheduledSpeechSource } from '../../../../../services/face/speechSource'
import { PhonemeTimingEngine } from '../../../../../services/visemes/phonemeTiming'
import type { VisemeWeights } from '../../../../../services/visemes/visemeTable'
import type { OrbUniforms, PortraitSignal } from '../orbUniforms'
import { seededRandom } from '../orbRandom'
import type { MarkMotion } from './markShape'

const unit = (v: number) => Math.max(0, Math.min(1, v))
const approach = (from: number, to: number, rate: number, dt: number) => to + (from - to) * Math.exp(-rate * dt)

/** Preserve an approaching bilabial closure even when its neighbours are wide vowels. */
function articulation(weights: Record<string, number>) {
  const result: Partial<VisemeWeights> = {}
  for (const [key, strength] of Object.entries(weights)) {
    const shape = VISEME_TO_ARKIT[key.slice('viseme:'.length) as keyof typeof VISEME_TO_ARKIT]
    if (!shape) continue
    for (const [name, value] of Object.entries(shape)) {
      const target = name as keyof VisemeWeights
      result[target] = Math.max(result[target] ?? 0, value * strength)
    }
  }
  return result
}

/** One playhead per head. Replacing or interrupting the utterance discards its pending shapes. */
export function neuralFace(deltas: Float32Array) {
  const schedule = new ScheduledSpeechSource()
  const estimate = new PhonemeTimingEngine()
  const random = seededRandom(57)
  let start = -1
  let nextLook = 1.3
  let welcome = 0
  let speechBlink = 3.7
  let dx = 0
  let dy = 0
  const extra = new Float32Array(9)
  const face = { jaw: 0, blink: 0, smile: 0, deltas, extra }

  function sample(signal: PortraitSignal): Partial<VisemeWeights> | null {
    const { text, duration, startTime, elapsed, timings, audio } = signal
    if (start !== startTime) {
      start = startTime
      schedule.update(null)
      estimate.clear()
      if (text && start > 0) estimate.setUtterance(text, duration)
    }
    const active = start > 0 && elapsed >= 0 && elapsed < duration
    if (active && schedule.update(timings)) {
      if (schedule.silentAt(elapsed)) return null
      const weights = schedule.weightsAt(elapsed)
      return Object.keys(weights).length ? articulation(weights) : null
    }
    if (!active || (audio && !audio.isSpeaking)) return null
    return estimate.getActiveViseme(elapsed)
  }

  function updateFace(
    uniforms: OrbUniforms,
    motion: Pick<MarkMotion, 'shut' | 'syllable'>,
    dt: number,
    gazeYaw = 0,
    gazePitch = 0
  ) {
    const speech = uniforms.portrait.value
    const shape = speech && sample(speech)
    const audio = speech?.audio
    const active = audio?.isSpeaking
    const pause = speech && schedule.silentAt(speech.elapsed)
    const energy = pause ? 0 : active ? unit(audio.energy * 2.2) : speech ? 0 : motion.syllable
    const closure = unit((shape?.mouthPressLeft ?? 0) * 2.5)
    // Preserve acoustic dynamics without turning a quiet rounded vowel into an open jaw.
    const gain = active ? 0.66 + 0.45 * energy : 1
    // A portrait has no brow or eye-wide field. Read the alert look as a
    // rounded jaw, reserving every mouth channel for speech during a turn.
    const speaking = active || shape || (speech && speech.startTime > 0 && speech.elapsed < speech.duration)
    const look = speaking ? undefined : speech?.emotionTargets
    const happy = unit(look?.mouthSmile ?? 0)
    const alert = unit(Math.min(look?.browInnerUp ?? 0, ((look?.eyeWideLeft ?? 0) + (look?.eyeWideRight ?? 0)) / 2))
    const open = shape ? (shape.jawOpen ?? 0) * gain : Math.max(energy * 0.52, alert * 0.55)
    // A small acknowledgement on entering listening relaxes even on a long question.
    const listen = uniforms.uListen.value
    welcome = approach(welcome, listen, 1.15, dt)
    const greeting = 0.055 + 0.08 * listen + 0.16 * Math.max(0, listen - welcome) + 0.36 * uniforms.uPoke.value
    // Let a smile reach the eyes. Closed, pursed and rolled lip shapes
    // still belong to the viseme, even at the peak of a greeting.
    const warmth = speech?.reducedMotion ? 0 : unit(speech?.expression?.smile ?? 0)
    const roundedLip = shape?.mouthFunnel || shape?.mouthPucker || shape?.mouthRollLower
    const smile = Math.max(happy, greeting * (1 - alert)) + (roundedLip ? 0 : warmth)
    // These LAM jaws travel about 40 mm at full range. Limit a stressed vowel to about 20 mm.
    face.jaw = approach(face.jaw, Math.min(0.5, unit(open)) * (1 - closure), closure > 0 ? 85 : 47, dt)
    face.smile = approach(face.smile, unit(smile + (shape?.mouthSmileLeft ?? 0)) * (1 - closure), 26, dt)
    // MarkMotion holds its eyelids still while speaking. Avoid a frozen stare on long replies.
    if (uniforms.uSpeak.value < 0.3 || speech?.reducedMotion) speechBlink = 3.7
    else if ((speechBlink -= dt) < -0.23) speechBlink = 2.6 + 2.4 * random()
    const phase = unit(-speechBlink / 0.23)
    face.blink = unit(Math.max(motion.shut, 4 * phase * (1 - phase), warmth * 0.42))
    const set = (i: number, target: number, speed = 34) => {
      const value = approach(extra[i], unit(target), speed, dt)
      extra[i] = value < 0.0001 ? 0 : value
    }
    const rounded = energy * (audio?.lowBand ?? 0)
    const spread = energy * (audio?.midBand ?? 0)
    set(0, closure * 0.28, 55)
    set(1, shape ? (shape.mouthFunnel ?? 0) * 1.25 : Math.max(rounded * 0.48, alert * 0.7))
    set(2, shape ? (shape.mouthPucker ?? 0) * 1.25 : Math.max(rounded * 0.28, alert * 0.38))
    set(3, shape ? (shape.mouthStretchLeft ?? 0) * 1.3 : spread * 0.5)
    set(4, shape ? (shape.mouthRollLower ?? 0) : energy * (audio?.highBand ?? 0) * 0.26)

    // The eyes settle first. Keep small fixations independent of head turning and blinking.
    if (speech?.reducedMotion) {
      dx = dy = 0
    } else if ((nextLook -= dt) <= 0) {
      nextLook = 0.7 + 1.8 * random()
      dx = (random() - 0.5) * 0.34
      dy = (random() - 0.5) * 0.18
    }
    const visible = 1 - face.blink
    const drift = 1 - 0.7 * listen
    const right = (gazeYaw * 4.5 + dx * drift) * visible
    const up = (gazePitch * 4.2 + dy * drift) * visible
    set(5, right)
    set(6, -right)
    set(7, up)
    set(8, -up)
  }
  return { face, updateFace }
}

export const useNeuralFace = (deltas: Float32Array) => useMemo(() => neuralFace(deltas), [deltas])
