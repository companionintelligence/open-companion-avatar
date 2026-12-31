import { juneExpression } from '@ci-avatar/engine/face'
import type { SpeechTimings } from '../tts/ttsService'

// A long voiced vowel is a useful stress cue when the synthesizer has not sent
// prosody tags. Keep the longest in a short group. The lead and tail of one
// accent finish before we need to sample the next one.
function accents(timings: SpeechTimings): number[] {
  const { visemes, vtimes, vdurations, words, wtimes, wdurations } = timings
  const phonetic = Boolean(visemes?.length && vtimes && vdurations)
  const labels = phonetic ? visemes! : words
  const starts = phonetic ? vtimes! : wtimes
  const lengths = phonetic ? vdurations! : wdurations
  const points: number[] = []
  let longest = 0
  for (let i = 0; i < labels.length; i++) {
    if (phonetic && !/^(aa|E|I|O|U)$/i.test(labels[i])) continue
    const length = lengths[i]
    const time = (starts[i] + length * 0.45) / 1000
    if (!Number.isFinite(time) || time < 0 || length < (phonetic ? 65 : 220)) continue
    if (!points.length || time - points[points.length - 1] >= 1.25) {
      points.push(time)
      longest = length
    } else if (length > longest && time - points[points.length - 1] < 0.5) {
      points[points.length - 1] = time
      longest = length
    }
  }
  return points
}

/** One per guide. Reads the outgoing playback clock only, never the microphone. */
export class JunePerformance {
  private timings?: SpeechTimings | null
  private points: number[] = []
  private onset = -Infinity
  private lastSound = -Infinity
  private accent = -Infinity

  line(text: string, elapsed: number, duration: number, timings?: SpeechTimings | null) {
    if (this.timings !== timings) {
      this.points = timings ? accents(timings) : []
      this.timings = timings
    }
    const accent = this.points.find(at => elapsed <= at + 0.8) ?? this.points.at(-1)
    return juneExpression({ text, elapsed, duration, accent })
  }

  /** WebRTC has no word schedule. Follow actual voiced onsets across short gaps. */
  live(now: number, voiced: boolean, energy: number) {
    if (!Number.isFinite(now) || now < this.lastSound || now - this.lastSound > 0.35) this.reset()
    if (voiced) {
      if (!Number.isFinite(this.onset)) this.onset = now
      this.lastSound = now
      if (!Number.isFinite(this.accent) || (energy >= 0.26 && now - this.accent >= 1.25)) {
        this.accent = now + 0.28
      }
    }
    if (!Number.isFinite(this.onset)) return {}
    // The end time slides with heard speech. If sound ceases the ordinary
    // release envelope settles to rest without a timer or a lookahead buffer.
    return juneExpression({
      text: '', intent: 'explain', elapsed: now - this.onset, duration: this.lastSound - this.onset + 0.35,
      accent: this.accent - this.onset
    })
  }

  reset() {
    this.onset = this.lastSound = this.accent = -Infinity
    this.timings = undefined
    this.points = []
  }
}
