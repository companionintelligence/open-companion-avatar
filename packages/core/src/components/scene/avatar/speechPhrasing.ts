import { defaultEmoteConfig } from '../../../services/emote/configs/emoteConfig'
import { speechNodOffset } from '../../../services/emote/modules/speechNods'

/** Seconds. Keep the hands up between words, but let them settle at a longer pause. */
const pause = 0.32
const minimumVoiced = 0.75
const betweenDips = 1.8

/** One avatar's playback rhythm. Only the outgoing voice's activity bit reaches here. */
export class SpeechPhrasing {
  private time = 0
  private sounded = 0
  private quiet = Infinity
  private lastDip = -Infinity

  get speaking() {
    return this.quiet < pause
  }

  reset() {
    this.time = this.sounded = 0
    this.quiet = Infinity
    this.lastDip = -Infinity
  }

  /** Return the pitch to add to the head, in radians. The gaze engine already handles sway. */
  update(dt: number, voiced: boolean, free: boolean): number {
    // A suspended tab is not evidence of a pause in the audio.
    if (!(dt >= 0 && dt < pause)) {
      this.reset()
      return 0
    }
    this.time += dt
    if (voiced) {
      this.sounded += dt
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
    }
    const { enabled, amplitudeDeg } = defaultEmoteConfig.speech.nods
    if (!enabled || this.time - this.lastDip >= betweenDips) return 0
    return speechNodOffset({
      tMs: this.time * 1000,
      speakingSinceMs: 0,
      phraseEndsMs: [this.lastDip * 1000],
      amplitudeDeg
    }).pitchRad
  }
}
