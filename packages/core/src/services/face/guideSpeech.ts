import { mixSpeech } from './neuralSpeech'

export type Guide = 'oscar' | 'june' | 'iris'

// Studio sets this fragment only on its own fitted June derivatives. Blob
// URLs are session-specific and intentionally absent from the public roster.
export const TURNTABLE_RIG = '#/turntable/rocketbox/female.glb'

export function guideFor(id: string | undefined, source?: string): Guide | undefined {
  if (id === 'oscar' || id === 'june' || id === 'iris') return id
  return !id && source?.startsWith('blob:') && source.endsWith(TURNTABLE_RIG) ? 'june' : undefined
}

// June's measured delivery is the reference. Oscar rounds his vowels more
// deliberately. Iris has a brighter, more spread E and I. Never weaken lip contact.
const accents: Record<Guide, Record<string, number>> = {
  oscar: { 'viseme:O': 1.16, 'viseme:U': 1.08, 'viseme:aa': 1.08 },
  june: {},
  iris: { 'viseme:E': 1.18, 'viseme:I': 1.2, 'viseme:aa': 1.13 }
}

/** The recorded voices and their rendered previews share the same articulation. */
export function guideMouth(guide: Guide, timed: Record<string, number>) {
  const weights = mixSpeech('timed', timed, null, 1)
  const closure = weights['viseme:PP'] ?? 0
  let total = 0
  for (const key in weights) {
    if (key === 'viseme:PP') continue
    weights[key] *= accents[guide][key] ?? 1
    total += weights[key]
  }
  // The head applies simultaneous morphs additively. Keep their combined
  // travel within a single pose, even with three short sounds in one ramp.
  if (total > 1 - closure) {
    const scale = (1 - closure) / total
    for (const key in weights) if (key !== 'viseme:PP') weights[key] *= scale
  }
  return weights
}

/**
 * The timed track already fades each shape. Letting the compositor add a
 * second release can keep the preceding vowel open across a short p, b or m.
 * Explicitly finish only those shapes that this track was driving last frame.
 */
export class GuideVisemes {
  private previous?: Record<string, number>

  finish(weights: Record<string, number>, timed = true) {
    const last = this.previous
    if (last) {
      for (const key in last) {
        if (last[key] > 0 && key.startsWith('viseme:') && !(key in weights)) weights[key] = 0
      }
    }
    // End the last timed shapes once, even if the audio service has already
    // dropped its timings. Keep any new acoustic or word cues intact.
    this.previous = timed ? weights : undefined
  }
}
