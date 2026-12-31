import type { AudioLipSyncState } from '../visemes/audioLipSync'

type OutputClock = Pick<AudioContext, 'currentTime' | 'state'> &
  Partial<Pick<AudioContext, 'getOutputTimestamp' | 'outputLatency'>>

/**
 * The graph renders ahead of the speakers. Convert the device's last presentation
 * timestamp to the current frame, keeping both clocks in seconds. Never subtract
 * outputLatency again when the timestamp already includes it.
 */
export function presentedTime(context: OutputClock, now: number, rendered = context.currentTime): number {
  if (context.state !== 'running') return rendered
  try {
    const stamp = context.getOutputTimestamp?.()
    if (
      stamp?.contextTime != null &&
      stamp.performanceTime != null &&
      stamp.contextTime >= 0 &&
      stamp.performanceTime > 0
    ) {
      const age = (now - stamp.performanceTime) / 1000
      const position = stamp.contextTime + age
      // Reject stale timestamps across a resume or output change and WebViews
      // reporting wall-clock timestamps instead of performance.now() units.
      if (age >= 0 && age < 0.25 && position <= rendered && rendered - position < 1) return position
    }
  } catch {
    // Some WebViews expose a stub that throws before the first callback.
  }
  const latency = context.outputLatency
  return latency && latency > 0 && latency < 1 ? Math.max(0, rendered - latency) : rendered
}

interface SpeechInfo {
  audioContext: OutputClock | null
  startTime: number
}

type Energy = AudioLipSyncState | null

/** Per-avatar playout clock. Audio scheduling and interruption never wait on animation. */
export class SpeechClock {
  private context?: OutputClock | null
  private start = 0
  private last = -Infinity
  private readonly readings: { time: number; audio: AudioLipSyncState }[] = []

  sample(info: SpeechInfo | undefined, audio: Energy, now = performance.now()) {
    if (!info || !(info.startTime > 0)) {
      // An untimed live talk reply can replace TTS immediately on interruption.
      this.context = undefined
      this.readings.length = 0
      return { elapsed: Infinity, audio }
    }
    const { audioContext, startTime } = info
    if (audioContext !== this.context || startTime !== this.start) {
      this.context = audioContext
      this.start = startTime
      this.last = -Infinity
      this.readings.length = 0
    }
    if (audioContext && audioContext.state !== 'running') {
      this.readings.length = 0
      return { elapsed: -Infinity, audio: null }
    }
    const rendered = audioContext?.currentTime ?? now / 1000
    const at = audioContext ? presentedTime(audioContext, now, rendered) : rendered
    // A jittery device must not replay a short consonant.
    this.last = Math.max(this.last, at)
    const elapsed = this.last - startTime
    // The analyser gates timed shapes too. Sample the nearest FFT reading on
    // that same timeline so an upcoming pause cannot mute the preceding vowel.
    const queue = this.readings
    if (!audio || this.last >= rendered) {
      queue.length = 0
    } else {
      queue.push({ time: rendered, audio })
      while (queue.length > 1 && (queue.length > 120 || (queue[0].time + queue[1].time) / 2 <= this.last)) {
        queue.shift()
      }
      audio = queue[0].audio
    }
    return { elapsed, audio: elapsed >= 0 ? audio : null }
  }
}
