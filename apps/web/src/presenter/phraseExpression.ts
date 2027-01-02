import { MathUtils } from 'three'
import type { measureLips } from './measureLips'
import type { CallPreferences } from './session'

const delivery = {
  neutral: { gain: 1, smile: 0.035 },
  calm: { gain: 0.52, smile: 0.04 },
  direct: { gain: 0.7, smile: 0.025 },
  warm: { gain: 1, smile: 0.1 },
  bright: { gain: 1.2, smile: 0.09 },
}

// Use the already measured voice. Look for a stressed vowel, ignoring
// sibilants and the leading/trailing silence some synthesizers include.
export function phraseExpression(
  text: string,
  duration: number,
  sample: ReturnType<typeof measureLips>['sample'],
  style?: CallPreferences['style']
) {
  let first = Infinity
  let last = 0
  const beats: { at: number; strength: number }[] = []
  for (let i = 0; i * 0.02 < duration; i++) {
    const at = i * 0.02
    const sound = sample(at)
    if (!sound.isSpeaking) continue
    first = Math.min(first, at)
    last = at
    const strength = sound.energy * (1 - sound.highBand)
    if (strength < 0.2) continue
    const prev = beats.at(-1)
    if (!prev || at - prev.at > 1.1) beats.push({ at, strength })
    else if (prev.strength < strength) beats[beats.length - 1] = { at, strength }
  }
  const question = /[?？][”"']?$/u.test(text.trim())
  const gentle = /\b(sorry|apologize|condolences|grief|painful|loss)\b/i.test(text)
  const greeting = /^(hi|hey|hello|welcome|thanks|thank you|congratulations)\b/i.test(text.trim())
  const tone = delivery[style ?? 'neutral']
  const gain = gentle ? 0.45 : tone.gain
  const smile = gentle ? 0 : greeting ? 0.16 : tone.smile
  const pulse = (offset: number, width: number) => 1 - MathUtils.smootherstep(Math.abs(offset), 0, width)

  // All cues use the speech playhead, so skipped frames cannot queue a nod.
  return (t: number) => {
    if (t <= first || t >= last + 0.32) return
    const envelope =
      MathUtils.smootherstep(t - first, 0, 0.22) * MathUtils.smootherstep(last + 0.32 - t, 0, 0.36)
    const lift = question ? pulse(t - last + 0.09, 0.55) : 0
    let nod = 0
    for (const beat of beats) {
      const offset = t - beat.at
      nod += beat.strength * (pulse(offset - 0.06, 0.25) - 0.38 * pulse(offset - 0.3, 0.24))
    }
    return {
      pitch: gain * envelope * (nod * 0.085 * (1 - lift) - 0.044 * lift),
      roll: gain * envelope * (lift * 0.042 + (greeting ? 0.02 * pulse(t - first - 0.33, 0.55) : 0)),
      smile: gain * envelope * smile,
    }
  }
}
