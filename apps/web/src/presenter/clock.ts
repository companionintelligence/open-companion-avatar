// Plan small, monotonic adjustments against model phonemes. Never extrapolate images.
import type { LineTimings } from '@ci-avatar/core/components/duet'
export interface Cue {
  offset: number
  duration: number
  timings: Required<LineTimings>
}
const shapes: Record<string, number> = {
  sil: 0,
  PP: 0.02,
  FF: 0.18,
  TH: 0.27,
  DD: 0.38,
  kk: 0.44,
  CH: 0.26,
  SS: 0.19,
  nn: 0.27,
  RR: 0.36,
  aa: 0.99,
  E: 0.64,
  I: 0.41,
  O: 0.69,
  U: 0.32,
}
function targetAt(cues: Cue[], ms: number) {
  const line = cues.find((x) => x.offset * 1000 <= ms && ms < (x.offset + x.duration) * 1000)
  if (!line) return 0
  const t = ms - line.offset * 1000,
    { vtimes, vdurations, visemes } = line.timings
  let j = vtimes.length - 1
  while (j >= 0 && vtimes[j] > t) j--
  return j < 0 || t > vtimes[j] + vdurations[j] ? 0 : (shapes[visemes[j]] ?? 0.38)
}
// Move the boundary between two images, not the image sequence. A frame
// whose mouth better matches a phoneme can arrive up to 8 ms earlier. This
// leaves at least 24 ms per image on an uninterrupted 25 Hz stream.
const period = 40
const advance = 8
function boundary(n: number, gaps: number[], cues: Cue[]) {
  const a = gaps[n - 1],
    b = gaps[n]
  if (!Number.isFinite(a) || !Number.isFinite(b)) return n * period
  const target = targetAt(cues, n * period)
  const advantage = Math.abs(a - target) - Math.abs(b - target)
  return n * period - advance * Math.max(-1, Math.min(1, 2 * advantage))
}

// Call on every paint, even within one 40 ms audio interval. A second paint
// can recover a short stall, while a long stall must seek to the live clock.
export function pictureAt(ms: number, available: number, gaps: number[], cues: Cue[], prior: number) {
  if (!available) return -1
  const now = Math.max(0, Math.floor(ms / period))
  let next = Math.min(now, available - 1)
  if (next > 0 && ms < boundary(next, gaps, cues)) next--
  else if (next + 1 < available && ms >= boundary(next + 1, gaps, cues)) next++
  if (prior >= 0 && next > prior + 1 && now - prior <= 3) next = Math.min(prior + 1, now + 1)
  return Math.max(prior, next)
}

// Detector units are lip separation / mouth width. Allow for the smaller
// aperture of John's portrait, which also uses a closer landmark crop.
export function opening(gap: number, actor: string) {
  if (!Number.isFinite(gap) || gap < 0 || gap > 1) return NaN
  const peak = actor === 'john' ? 0.145 : actor === 'jane' ? 0.265 : 0.212
  return Math.min(1, Math.max(0, (gap - 0.016) / (peak - 0.016)))
}
