// Plan small, monotonic adjustments against model phonemes. Never extrapolate images.
import type { LineTimings } from '@ci-avatar/core/components/duet'
export interface Cue {
  offset: number
  duration: number
  timings: Required<LineTimings>
}
type Path = { n: number; cost: number; held: boolean; first: number }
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
export function shape(cues: Cue[], i: number) {
  const t = i * 40 + 20
  return 0.2 * targetAt(cues, t - 26) + 0.55 * targetAt(cues, t) + 0.25 * targetAt(cues, t + 26)
}
export function pick(
  i: number,
  available: number,
  gaps: number[],
  cues: Cue[],
  prior: number,
  priorTime: number,
  held: boolean,
) {
  if (i === priorTime) return prior
  if (
    i < 1 ||
    i >= available ||
    i - priorTime !== 1 ||
    Math.abs(prior - priorTime) > 2 ||
    !Number.isFinite(gaps[i])
  )
    return Math.max(prior, Math.min(i, available - 1))
  // Never spend latency for new frames. Look only at the short portion already decoded.
  const limit = Math.min(i + 6, available - 1)
  let parents = [{ n: prior, cost: 0, held, first: -1 }]
  for (let k = i; k <= limit; k++) {
    const goal = shape(cues, k),
      next = new Map<number, Path>()
    for (const path of parents)
      for (const step of [1, 0, 2]) {
        const j = path.n + step,
          diff = j - k
        if (Math.abs(diff) > 2 || j < 0 || j >= available || !Number.isFinite(gaps[j])) continue
        if (step === 0 && path.held) continue
        const loss = (gaps[j] - goal) ** 2 * (goal < 0.11 ? 1.35 : 1)
        const cost =
          path.cost +
          loss +
          0.012 * diff ** 2 +
          (step === 1 ? 0 : 0.11) +
          (k === limit ? 0.048 * diff ** 2 : 0)
        const key = 2 * j + (step === 0 ? 1 : 0)
        if (!next.has(key) || next.get(key)!.cost > cost)
          next.set(key, { cost, n: j, held: step === 0, first: path.first === -1 ? j : path.first })
      }
    if (!next.size) break
    parents = [...next.values()]
  }
  const chosen = parents.reduce((a, b) => (a.cost < b.cost ? a : b)).first
  return chosen < 0 ? Math.max(prior, i) : chosen
}

// Detector units are lip separation / mouth width. Allow for the smaller
// aperture of John's portrait, which also uses a closer landmark crop.
export function opening(gap: number, actor: string) {
  if (!Number.isFinite(gap) || gap < 0 || gap > 1) return NaN
  const peak = actor === 'john' ? 0.145 : actor === 'jane' ? 0.265 : 0.212
  return Math.min(1, Math.max(0, (gap - 0.016) / (peak - 0.016)))
}
