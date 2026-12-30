/**
 * Web Speech has no sample clock. Start one estimate at the *actual* start
 * callback. Each word boundary replaces its estimate and shifts the remaining
 * words, without restarting the utterance or waiting for the whole transcript.
 * Entries are UTF-16 spans so repeated words and surrogate pairs can be matched
 * by the engine's charIndex. One instance belongs to one queued sentence.
 */
export class DeviceTimeline {
  private readonly spans: { start: number; end: number; text: string; duration: number }[] = []
  private readonly anchors = new Map<number, number>()
  private latest = -1
  private firstEngineTime = 0
  private firstWallTime = 0

  constructor(text: string, speed: number) {
    const rate = Number.isFinite(speed) && speed > 0 ? speed : 1
    for (const match of text.matchAll(/\S+/gu)) {
      const word = match[0]
      const pause = /[.!?]$/.test(word) ? 140 : /[,;:]$/.test(word) ? 85 : 0
      this.spans.push({
        text: word, start: match.index, end: match.index + word.length,
        duration: (Math.max(140, 65 + 55 * word.length) + pause) / rate
      })
      // Avoid repeatedly phoneticizing an arbitrarily long input on a device.
      if (this.spans.length === 256) break
    }
  }

  /** elapsed is engine seconds or milliseconds. wallMs is time since onstart. */
  boundary(index: number, elapsed: number, wallMs: number): boolean {
    if (!Number.isInteger(index) || index < 0 || !Number.isFinite(wallMs) || wallMs < 0) return false
    const position = this.spans.findIndex((span) => span.end > index)
    if (position <= this.latest) return false
    const previous = this.anchors.get(this.latest) ?? -1
    let at = wallMs
    if (this.latest < 0) {
      // Some engines include voice warmup in elapsedTime. Only *differences*
      // between events from this utterance are comparable to our audio clock.
      this.firstEngineTime = elapsed
      this.firstWallTime = wallMs
    } else {
      const delta = elapsed - this.firstEngineTime
      const wallDelta = wallMs - this.firstWallTime
      const inMs = Math.abs(delta - wallDelta) <= Math.abs(delta * 1000 - wallDelta) ? delta : delta * 1000
      // Late batches are common under render load. Never push a shape into
      // the future by more than one frame, or replay a stale batch.
      const candidate = this.firstWallTime + inMs
      if (inMs > 0 && candidate > previous && candidate <= wallMs + 16 && candidate >= wallMs - 250)
        at = candidate
    }
    if (at <= previous) return false
    this.anchors.set(position, at)
    this.latest = position
    return true
  }

  snapshot() {
    const words: string[] = [], wtimes: number[] = [], wdurations: number[] = []
    let at = 0
    // Keep measured starts fixed. Compress skipped estimates into the gap
    // between measured anchors, so no two words own the same time interval.
    let from = 0
    const append = (until: number, scale: number) => {
      for (; from < until; from++) {
        const span = this.spans[from]
        words.push(span.text)
        wtimes.push(at)
        const duration = span.duration * scale
        wdurations.push(duration)
        at += duration
      }
    }
    for (const [position, anchor] of this.anchors) {
      let predicted = 0
      for (let i = from; i < position; i++) predicted += this.spans[i].duration
      if (predicted) append(position, Math.max(0, anchor - at) / predicted)
      at = anchor
    }
    append(this.spans.length, 1)
    return { words, wtimes, wdurations, observedStarts: this.anchors.size, duration: at / 1000 }
  }
}
