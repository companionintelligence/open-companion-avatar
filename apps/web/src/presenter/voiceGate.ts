// Gate microphone samples inside the 16 kHz worklet. Only completed phrases
// leave the processor. Use sample counts so stalled animation cannot extend a turn.
export class VoiceGate {
  private samples = new Int16Array(19 * 16000)
  private offset = 0
  private active = false
  private voiced = 0
  private quiet = 0
  private floor = 0.004
  private paused = false
  private playing = false
  private readonly emit: (data: 'onset' | 'limit' | Int16Array) => void

  constructor(emit: (data: 'onset' | 'limit' | Int16Array) => void) {
    this.emit = emit
  }
  mode(mode: 'playing' | 'waiting' | 'listening' | 'clear') {
    if (mode === 'clear' || mode === 'waiting') this.reset()
    this.paused = mode === 'waiting'
    this.playing = mode === 'playing'
  }
  private reset() {
    this.samples.fill(0, 0, this.offset)
    this.voiced = this.quiet = this.offset = 0
    this.active = false
  }
  private finish() {
    const end = Math.min(this.offset, this.offset - this.quiet + 1280)
    const result = this.samples.slice(0, end)
    this.reset()
    this.paused = true
    this.emit(result.length >= 4000 ? result : 'limit')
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
      this.quiet = 0
      this.voiced += chunk.length
    } else {
      this.quiet += chunk.length
      if (this.quiet > 960) this.voiced = 0
    }
    if (this.active) {
      if (this.quiet >= 16 * 440) this.finish()
      return
    }
    if (this.voiced >= 16 * (this.playing ? 168 : 120)) {
      this.active = true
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
