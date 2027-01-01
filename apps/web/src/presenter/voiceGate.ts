export const ENDPOINT_MS = 440
const DRAFT_PAUSES_MS = [80, 96, 128]

// Use 16 kHz sample counts so delayed UI work cannot extend a recording.
// An optional snapshot can start local recognition during a pause. Only
// finish() confirms a turn, after the full silence interval.
export class VoiceGate {
  private samples = new Int16Array(19 * 16000)
  private offset = 0
  private onset = 0
  private active = false
  private snapshot = false
  private endpoint = ENDPOINT_MS
  private longPause = false
  private readonly preview?: (clip: Int16Array) => void
  private readonly resume?: () => void
  private attempts = 0
  private lastPreview = 0
  private voiced = 0
  private quiet = 0
  private near = 0
  private floor = 0.004
  private paused = false
  private playing = false
  private readonly emit: (data: 'onset' | 'limit' | Int16Array, quiet?: number) => void

  constructor(
    emit: (data: 'onset' | 'limit' | Int16Array, quiet?: number) => void,
    preview?: (clip: Int16Array) => void,
    resume?: () => void
  ) {
    this.resume = resume
    this.preview = preview
    this.emit = emit
  }
  mode(mode: 'playing' | 'waiting' | 'listening' | 'clear') {
    if (mode === 'clear' || mode === 'waiting') this.reset()
    this.paused = mode === 'waiting'
    this.playing = mode === 'playing'
  }
  // Snapshot length is monotonic during one utterance. A late hint
  // cannot accelerate a later pause after the caller resumed talking.
  completed(samples: number, question = false) {
    if (this.resume && this.snapshot && samples === this.lastPreview && samples - this.onset - 1280 >= 12000)
      this.endpoint = question ? 320 : 368
  }
  private reset() {
    this.endpoint = ENDPOINT_MS
    this.longPause = false
    this.samples.fill(0, 0, this.offset)
    this.near = this.voiced = this.quiet = this.offset = 0
    this.active = false
    this.onset = 0
    this.attempts = this.lastPreview = 0
    this.snapshot = false
  }
  private clip() {
    const end = Math.min(this.offset, this.offset - this.quiet + 1280)
    return this.samples.slice(0, end)
  }
  private finish() {
    const result = this.clip()
    const quiet = this.quiet
    this.reset()
    this.paused = true
    this.emit(result.length >= 4000 ? result : 'limit', quiet)
  }
  // A loud impulse or fan hiss should not invoke the low-latency path. Look
  // for a voiced period of 2.5–13 ms in the most recent 32 ms, with the
  // mean removed. This runs only after 64 ms of strong, consecutive input.
  private periodic() {
    if (this.offset < 512) return false
    const start = this.offset - 512
    for (let lag = 40; lag <= 208; lag += 2) {
      let x = 0,
        y = 0,
        xx = 0,
        yy = 0,
        xy = 0
      for (let k = start; k < start + 300; k += 3) {
        const a = this.samples[k],
          b = this.samples[k + lag]
        x += a
        y += b
        xx += a * a
        yy += b * b
        xy += a * b
      }
      const correlation = xy - (x * y) / 100
      if (correlation > 0 && correlation * correlation > 0.42 * (xx - (x * x) / 100) * (yy - (y * y) / 100))
        return true
    }
    return false
  }
  process(chunk: Float32Array) {
    if (!chunk.length || this.paused) return
    let power = 0
    for (const s of chunk) power += s * s
    const rms = Math.sqrt(power / chunk.length)
    // Raise the threshold during playback to reject residual loudspeaker echo.
    const floor = this.playing && !this.active ? 0.035 : 0.011
    const speech = rms > Math.max(floor, this.floor * (this.active ? 1.8 : 3.4))
    if (!speech && !this.active) this.floor += 0.025 * (Math.min(0.012, rms) - this.floor)
    if (this.offset + chunk.length > this.samples.length) {
      this.reset()
      this.paused = true
      this.emit('limit')
      return
    }
    for (const f of chunk)
      this.samples[this.offset++] = Math.max(-32768, Math.min(32767, Math.round(f * 32767)))
    if (speech) {
      if (this.snapshot) {
        this.longPause = this.quiet >= 16 * 200
        this.resume?.()
      }
      this.endpoint = ENDPOINT_MS
      this.snapshot = false
      this.quiet = 0
      this.voiced += chunk.length
    } else {
      this.quiet += chunk.length
      if (this.quiet > 960) this.voiced = 0
    }
    if (this.active) {
      // Eighty milliseconds is the complete tail retained by clip().
      // Once a pause has proved too short, allow two more worklet blocks
      // for a quiet consonant, then four more. Stay ahead of the endpoint.
      // A sustained new phrase is distinct from two nearby articulation
      // gaps. Start its last preview as soon as the full tail is captured.
      const fresh =
        (this.attempts === 2 || this.longPause) && this.offset - this.quiet - this.lastPreview >= 16000 * 0.55
      const pause = this.resume ? DRAFT_PAUSES_MS[fresh ? 0 : this.attempts] : 216
      if (this.quiet >= 16 * this.endpoint) this.finish()
      else if (
        this.preview &&
        this.attempts < DRAFT_PAUSES_MS.length &&
        !this.snapshot &&
        this.quiet >= 16 * pause &&
        this.offset <= 16000 * 10
      ) {
        this.snapshot = true
        const clip = this.clip()
        if (clip.length >= 4000) {
          this.lastPreview = clip.length
          this.attempts++
          this.preview(clip)
        }
      }
      return
    }
    this.near = this.playing && rms > Math.max(0.06, this.floor * 6) ? this.near + chunk.length : 0
    const quick = this.near >= 16 * 64 && this.periodic()
    const deliberate = this.voiced >= 16 * (this.playing ? 168 : 120)
    if (quick || (deliberate && (!this.playing || this.periodic()))) {
      this.active = true
      // Ignore pre-roll and the quiet tail when deciding whether this
      // utterance is long enough for an early sentence boundary.
      this.onset = Math.max(0, this.offset - this.voiced)
      this.emit('onset')
      return
    }
    // Keep at most 384 ms while waiting for a voice, including initial consonants.
    if (this.offset >= 6144) {
      this.samples.copyWithin(0, this.offset - 5120, this.offset)
      this.samples.fill(0, 5120, this.offset)
      this.offset = 5120
    }
  }
}
