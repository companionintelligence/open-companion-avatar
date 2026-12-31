export type JuneIntent = 'question' | 'welcome' | 'consider' | 'explain' | 'concern' | 'neutral'

export interface JuneExpressionInput {
  text: string
  /** Seconds of played speech, independent of render rate and network delay. */
  elapsed: number
  duration: number
  /** Time of the stressed syllable in seconds. Optional for unaligned voices. */
  accent?: number
  strength?: number
  intent?: JuneIntent
  reducedMotion?: boolean
}

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}

function inferIntent(text: string): JuneIntent {
  if (/\b(sorry|difficult|worried|unfortunately|afraid)\b/i.test(text)) return 'concern'
  if (/\?["'”’]*\s*$/.test(text)) return 'question'
  if (/^\s*(hi|hello|welcome|thanks?|yes|great|absolutely|sure|exactly)\b/i.test(text)) return 'welcome'
  if (/^\s*(maybe|perhaps|hmm|well|let me|imagine|consider)\b/i.test(text)) return 'consider'
  return 'explain'
}

/**
 * June's upper-face performance. Brows lead the syllable, the cheek follows,
 * and a question lifts again before the ending. No jaw, lip, blink or gaze
 * keys: speech owns articulation, autonomous eyes stay free to follow a target.
 * Stateless sampling makes a scrub, seek or interrupted turn deterministic.
 */
export function juneExpression({
  text, elapsed, duration, accent, strength = 1, intent, reducedMotion
}: JuneExpressionInput): Record<string, number> {
  if (reducedMotion || (!intent && !text.trim()) || !Number.isFinite(elapsed) || !Number.isFinite(duration) ||
      elapsed <= 0 || elapsed >= duration || !Number.isFinite(strength) || strength <= 0) return {}
  const mood = intent ?? inferIntent(text)
  if (mood === 'neutral') return {}

  const stress = accent !== undefined && Number.isFinite(accent) && accent >= 0 && accent < duration
    ? accent : Math.min(duration * 0.42, 0.72)
  const envelope = Math.min(1, strength) * smooth(elapsed / Math.min(0.17, duration * 0.28)) *
    smooth((duration - elapsed) / Math.min(0.24, duration * 0.26))
  const beat = (peak: number, lead: number, tail: number) =>
    smooth(1 + (elapsed - peak) / lead) * smooth(1 + (peak - elapsed) / tail)
  const focus = beat(stress - 0.06, 0.26, 0.48)
  const warmth = beat(stress + 0.09, 0.32, 0.68)
  const question = mood === 'question'
  const welcome = mood === 'welcome'
  const concern = mood === 'concern'
  const consider = mood === 'consider'
  const rise = question ? Math.max(focus * 0.8, beat(duration - 0.3, 0.5, 0.32)) : focus
  const brow = envelope * (0.09 + rise * (question ? 0.52 : 0.38))
  const cheek = envelope * (welcome ? 0.24 + warmth * 0.32 : 0.08 + warmth * 0.15)
  const wide = envelope * (question ? 0.1 + rise * 0.23 : focus * 0.17)
  const squint = envelope * (0.08 + warmth * (welcome ? 0.2 : 0.12))

  if (concern) return {
    browInnerUp: envelope * (0.33 + focus * 0.25),
    browDownLeft: brow * 0.48, browDownRight: brow * 0.4,
    eyeSquintLeft: squint, eyeSquintRight: squint
  }
  return {
    browInnerUp: brow * (consider ? 0.28 : 0.82),
    browOuterUpLeft: brow * (consider ? 0.06 : 0.78),
    browOuterUpRight: brow,
    cheekSquintLeft: cheek, cheekSquintRight: cheek * 0.9,
    ...(consider ? { browDownLeft: brow * 0.53 } : {}),
    ...(welcome || consider
      ? { eyeSquintLeft: squint, eyeSquintRight: squint * 0.86 }
      : { eyeWideLeft: wide * 0.92, eyeWideRight: wide })
  }
}
