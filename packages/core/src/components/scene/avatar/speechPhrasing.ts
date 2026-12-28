import { defaultEmoteConfig } from '../../../services/emote/configs/emoteConfig'
import { speechNodOffset } from '../../../services/emote/modules/speechNods'
import type { Guide } from '../../../services/face/guideSpeech'

/** Seconds. Keep the hands up between words, but let them settle at a longer pause. */
const pause = 0.32
const minimumVoiced = 0.75
const betweenDips = 1.8
const beginAfter = 0.09

// An architect takes a measured beat, the operator gives a quick acknowledgement,
// and the astronomer lifts her chin. Positive pitch looks down.
const onset = {
  oscar: { depth: 0.68, duration: 0.52 },
  june: { depth: 0.43, duration: 0.34 },
  iris: { depth: -0.72, duration: 0.6 }
}

/** One avatar's playback rhythm. Only the outgoing voice's activity bit reaches here. */
export class SpeechPhrasing {
  private time = 0
  private sounded = 0
  private quiet = Infinity
  private lastDip = -Infinity
  private opening = -Infinity
  private ready = false

  get speaking() {
    return this.quiet < pause
  }

  reset() {
    this.time = this.sounded = 0
    this.quiet = Infinity
    this.lastDip = -Infinity
    this.opening = -Infinity
    this.ready = false
  }

  /** Return the pitch to add to the head, in radians. The gaze engine already handles sway. */
  update(dt: number, voiced: boolean, free: boolean, guide?: Guide): number {
    // A suspended tab is not evidence of a pause in the audio.
    if (!(dt >= 0 && dt < pause)) {
      this.reset()
      return 0
    }
    this.time += dt
    if (voiced) {
      // Don't stack an opening beat on a nod still finishing the last sentence.
      if (!this.speaking) this.ready = this.time - this.lastDip >= 0.5 && this.time - this.opening >= betweenDips
      this.sounded += dt
      if (this.ready && this.sounded >= beginAfter) {
        this.opening = this.time - (this.sounded - beginAfter)
        this.ready = false
      }
      this.quiet = 0
    } else if (this.speaking) {
      this.quiet += dt
      if (!this.speaking) {
        if (free && this.sounded >= minimumVoiced && this.time - this.lastDip >= betweenDips) {
          // Place the beat on the boundary, independent of which frame first passed it.
          this.lastDip = this.time - (this.quiet - pause)
        }
        this.sounded = 0
      }
    }
    // Never replay a beat that gave way to an explicit gesture or a directed look.
    if (!free) {
      this.sounded = 0
      this.lastDip = -Infinity
      this.opening = -Infinity
      this.ready = false
    }
    const { enabled, amplitudeDeg } = defaultEmoteConfig.speech.nods
    if (!enabled) return 0
    if (guide) {
      const { duration, depth } = onset[guide]
      const phase = (this.time - this.opening) / duration
      if (phase >= 0 && phase < 1) {
        return ((depth * amplitudeDeg * Math.PI) / 180) * Math.sin(Math.PI * phase) ** 2
      }
    }
    if (this.time - this.lastDip >= betweenDips) return 0
    return speechNodOffset({
      tMs: this.time * 1000,
      speakingSinceMs: 0,
      phraseEndsMs: [this.lastDip * 1000],
      amplitudeDeg
    }).pitchRad
  }
}
