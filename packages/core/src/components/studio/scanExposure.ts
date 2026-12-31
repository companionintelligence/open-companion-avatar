import type { Camera } from './scanSurface'

type Observation = { samples: Float32Array; score: Float32Array }
type Gain = [number, number, number]

// Measure the same pieces of material, never the whole-frame average. A
// differently coloured back, hair, background, or a close-up should not set
// white balance. Match well exposed shared vertices, rejecting silhouettes,
// saturated highlights and pairs with little agreement on a common gain.
const binsPerStop = 96
function offset(a: Observation, b: Observation, c: number, histogram: Float64Array) {
  histogram.fill(0)
  let mass = 0
  const stride = Math.max(1, Math.ceil(a.score.length / 16000))
  for (let i = 0; i < a.score.length; i += stride) {
    const w = Math.min(1, a.score[i], b.score[i])
    if (w < 0.09) continue
    const j = 3 * i + c
    const x = a.samples[j],
      y = b.samples[j]
    if (x < 16 || y < 16 || x > 239 || y > 239) continue
    const at = binsPerStop + Math.round(binsPerStop * Math.log2(y / x))
    if (at < 0 || at >= histogram.length) continue
    histogram[at] += w
    mass += w
  }
  if (mass < 12) return
  let remaining = mass / 2
  let mid = 0
  while (mid < histogram.length - 1 && (remaining -= histogram[mid]) > 0) mid++
  let votes = 0,
    stops = 0
  for (let i = Math.max(0, mid - 10); i <= Math.min(mid + 10, histogram.length - 1); i++) {
    votes += histogram[i]
    stops += (i - binsPerStop) * histogram[i]
  }
  const agreement = votes / mass
  if (agreement < 0.45) return
  return { delta: stops / (votes * binsPerStop), weight: agreement ** 2 * Math.min(1, votes / 80) }
}

// Reject a tint if it fails to reduce the observed disagreement along the
// turn. A log ratio can overfit small errors on dark material and worsen
// brighter surfaces. Include shadows and highlights in this linear check.
function improvesOverlap(views: Observation[], gains: Gain[], channel: number) {
  let total = 0
  let reduction = 0
  for (const [i, a] of views.entries()) {
    const j = (i + 1) % views.length
    const b = views[j]
    for (let v = 0; v < a.score.length; v++) {
      if (a.score[v] < 0.09 || b.score[v] < 0.09) continue
      const x = a.samples[3 * v + channel]
      const y = b.samples[3 * v + channel]
      if (x < 0 || y < 0) continue
      const diff = Math.abs(Math.min(255, x * gains[i][channel]) - Math.min(255, y * gains[j][channel]))
      reduction += Math.abs(x - y) - diff
      total++
    }
  }
  return reduction > 0.02 * total
}

// Minimise sum(w_ij * (g_i - g_j - measured_ij)^2) in log space for the
// entire orbit, including the last-to-first overlap. This avoids drift from
// chaining pairwise adjustments. The small neutral prior centres every
// disconnected component independently, including a single unobserved view.
export function exposureGains(views: Observation[]): Gain[] {
  const n = views.length
  const gains = views.map((): Gain => [1, 1, 1])
  const histogram = new Float64Array(2 * binsPerStop + 1)
  for (let c = 0; c < 3; c++) {
    const rows = Array.from({ length: n }, () => new Float64Array(n + 1))
    for (let i = 0; i < n; i++) {
      rows[i][i] += 0.005
      for (let j = 0; j < i; j++) {
        const estimate = offset(views[i], views[j], c, histogram)
        if (!estimate) continue
        const { weight, delta } = estimate
        rows[i][i] += weight
        rows[j][j] += weight
        rows[i][j] -= weight
        rows[j][i] -= weight
        rows[i][n] += weight * delta
        rows[j][n] -= weight * delta
      }
    }
    // The regularised graph Laplacian is positive definite, at most 24 x 24.
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const ratio = rows[j][i] / rows[i][i]
        for (let k = i + 1; k <= n; k++) rows[j][k] -= ratio * rows[i][k]
      }
    }
    let energy = 0
    for (let i = n - 1; i >= 0; i--) {
      const g = (rows[i][n] /= rows[i][i])
      for (let j = 0; j < i; j++) rows[j][n] -= rows[j][i] * g
      energy += g * g
      gains[i][c] = 2 ** Math.max(-0.55, Math.min(0.55, g))
    }
    // A correction under one histogram bin RMS is comparable with 8-bit
    // sampling noise. Applying it repeatedly to detail crops creates tints.
    if (energy * binsPerStop ** 2 < n || !improvesOverlap(views, gains, c)) {
      for (const gain of gains) gain[c] = 1
    }
  }
  return gains
}

// The worker owns the transferred buffers. Apply the same colour correction
// to the main frame, close-up and auxiliary crops, once per distinct array.
// Finger filling, hair, highlights and the radiance pass all see the same RGB.
export function correctExposure(views: (Observation & { view: Camera })[]) {
  const gains = exposureGains(views)
  const seen = new Set<Uint8ClampedArray>()
  for (const [i, { view, samples }] of views.entries()) {
    const gain = gains[i]
    if (gain.every((g) => g === 1)) continue
    for (let k = 0; k < samples.length; k += 3) {
      if (samples[k] < 0) continue
      for (let c = 0; c < 3; c++) samples[k + c] = Math.min(255, samples[k + c] * gain[c])
    }
    const lut = gain.map((g) => Uint8ClampedArray.from({ length: 256 }, (_, v) => v * g))
    for (const image of [view, view.portrait, ...(view.details ?? [])]) {
      if (!image || seen.has(image.pixels)) continue
      const { pixels } = image
      seen.add(pixels)
      for (let k = 0; k < pixels.length; k += 4) {
        pixels[k] = lut[0][pixels[k]]
        pixels[k + 1] = lut[1][pixels[k + 1]]
        pixels[k + 2] = lut[2][pixels[k + 2]]
      }
    }
  }
}
