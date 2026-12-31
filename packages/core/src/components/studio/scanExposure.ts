import type { Camera } from './scanSurface'

type Observation = { samples: Float32Array; score: Float32Array }
type Gain = [number, number, number]

// Measure the same pieces of material, never the whole-frame average. A
// differently coloured back, hair, background, or a close-up should not set
// white balance. Match well exposed shared vertices, rejecting silhouettes,
// saturated highlights and pairs with little agreement on a common gain.
const binsPerStop = 96
const maxStops = 0.55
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
    const result = solve(rows)
    let energy = 0
    for (const [i, g] of result.entries()) {
      energy += g * g
      gains[i][c] = 2 ** Math.max(-maxStops, Math.min(maxStops, g))
    }
    // A correction under one histogram bin RMS is comparable with 8-bit
    // sampling noise. Applying it repeatedly to detail crops creates tints.
    if (energy * binsPerStop ** 2 < n || !improvesOverlap(views, gains, c)) {
      for (const gain of gains) gain[c] = 1
    }
  }
  return gains
}

// Both systems have a positive diagonal prior, so their normal matrices
// are positive definite. The largest one has 24 cameras × 5 × 9 knots.
function solve(rows: Float64Array[]) {
  const n = rows.length
  const result = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (!rows[j][i]) continue
      const ratio = rows[j][i] / rows[i][i]
      for (let k = i + 1; k <= n; k++) rows[j][k] -= ratio * rows[i][k]
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    result[i] = rows[i][n] / rows[i][i]
    for (let j = 0; j < i; j++) rows[j][n] -= rows[j][i] * result[i]
  }
  return result
}

type Projection = Observation & {
  view: Pick<Camera, 'pixels' | 'width' | 'height' | 'portrait' | 'details'>
  u: Float32Array
  sx: number
  left: number
  v: Float32Array
  sy: number
  top: number
}
const columns = 5
const bands = 9
const knots = columns * bands
// Undo the eight-texel gutter and crop transform applied in scanTexture.project.
function sourceX(p: Projection, k: number) {
  return (p.u[k] - 8) / p.sx + p.left
}
function sourceY(p: Projection, k: number) {
  return (p.v[k] - 8) / p.sy + p.top
}
function coordinate(x: number, size: number, count: number) {
  return Math.max(0, Math.min(count - 1, (x / size) * (count - 1)))
}
function multiplier(field: Float64Array, p: Projection, x: number, y: number) {
  const u = coordinate(x, p.view.width, columns)
  const v = coordinate(y, p.view.height, bands)
  const col = Math.min(columns - 2, Math.floor(u))
  const row = Math.min(bands - 2, Math.floor(v))
  const a = row * columns + col
  const b = a + columns
  const top = field[a] + (u - col) * (field[a + 1] - field[a])
  const bottom = field[b] + (u - col) * (field[b + 1] - field[b])
  return top + (v - row) * (bottom - top)
}

function atVertex(field: Float64Array, p: Projection, k: number) {
  return multiplier(field, p, sourceX(p, k), sourceY(p, k))
}

// Cross-light can cast opposite shadows on two shoulders at the same height.
// Estimate a coarse neutral illumination field per camera. Each observation
// couples four bilinear weights on each of two views of the *same* vertex.
// No spatial or cross-camera averaging of the source texture is needed.
function illumination(views: Projection[], gains: Gain[]) {
  if (views.length < 4) return
  const n = views.length * knots
  const rows = Array.from({ length: n }, () => new Float64Array(n + 1))
  const supported = new Set<number>()
  const indices = new Uint16Array(8)
  const weights = new Float64Array(8)
  const term = (i: number, k: number, slot: number, sign: number) => {
    const p = views[i]
    const x = coordinate(sourceX(p, k), p.view.width, columns)
    const y = coordinate(sourceY(p, k), p.view.height, bands)
    const col = Math.min(columns - 2, Math.floor(x))
    const row = Math.min(bands - 2, Math.floor(y))
    const u = x - col
    const v = y - row
    const a = i * knots + row * columns + col
    indices[slot] = a
    indices[slot + 1] = a + 1
    indices[slot + 2] = a + columns
    indices[slot + 3] = a + columns + 1
    weights[slot] = sign * (1 - u) * (1 - v)
    weights[slot + 1] = sign * u * (1 - v)
    weights[slot + 2] = sign * (1 - u) * v
    weights[slot + 3] = sign * u * v
  }
  function smooth(i: number, j: number, weight: number) {
    rows[i][i] += weight
    rows[j][j] += weight
    rows[i][j] -= weight
    rows[j][i] -= weight
  }
  for (let i = 0; i < n; i++) {
    // Unsupported areas decay to global exposure. Smooth across occlusions
    // in both axes, never across the boundary between cameras.
    rows[i][i] += 0.3
    if (i % columns) smooth(i, i - 1, 24)
    if (i % knots >= columns) smooth(i, i - columns, 2)
  }
  for (const [i, a] of views.entries()) {
    const j = (i + 1) % views.length
    const b = views[j]
    // One spurious match can yield an extreme ratio. Require support
    // across a camera pair before it can influence the lighting field.
    function visibility(k: number) {
      const w = Math.min(1, a.score[k], b.score[k])
      if (w < 0.09 || a.samples[3 * k] < 0 || b.samples[3 * k] < 0) return 0
      // One clipped channel already biases the inferred brightness.
      for (let c = 3 * k; c < 3 * k + 3; c++) if (a.samples[c] > 239 || b.samples[c] > 239) return 0
      return w
    }
    let support = 0
    for (let k = 0; k < a.score.length && support < 12; k++) support += visibility(k)
    if (support < 12) continue
    for (let k = 0; k < a.score.length; k++) {
      const visible = visibility(k)
      if (!visible) continue
      let x = 0,
        y = 0,
        gap = 0
      for (let c = 0; c < 3; c++) {
        const l = a.samples[3 * k + c] * gains[i][c]
        const r = b.samples[3 * k + c] * gains[j][c]
        x += l
        y += r
        gap += Math.abs(l - r)
      }
      if (Math.min(x, y) < 72 || Math.max(x, y) > 700) continue
      // A change in hue or very large jump suggests occlusion or a
      // misregistered edge. Give those little leverage on the whole row.
      const w = (visible * Math.min(x, y)) / 300 / (1 + ((gap - Math.abs(x - y)) / 24) ** 2 + (gap / 96) ** 2)
      supported.add(i)
      supported.add(j)
      const delta = Math.log2(y / x)
      term(i, k, 0, 1)
      term(j, k, 4, -1)
      for (let t = 0; t < weights.length; t++) {
        const eq = rows[indices[t]]
        const basis = w * weights[t]
        for (let u = 0; u < weights.length; u++) eq[indices[u]] += basis * weights[u]
        eq[n] += basis * delta
      }
    }
  }
  // A shared gradient in every camera is usually the light on the
  // subject itself. Only cameras with evidence contribute to this prior.
  if (!supported.size) return
  for (const i of supported)
    for (const j of supported) for (let k = 0; k < knots; k++) rows[i * knots + k][j * knots + k] += 48 / supported.size
  const result = solve(rows)
  const fields = views.map((_, i) => result.subarray(i * knots, (i + 1) * knots))
  // Enforce one exposure budget per camera, including the earlier
  // white balance. A shared bound keeps a neutral gradient neutral.
  for (const [i, field] of fields.entries()) {
    const low = Math.max(2 ** -0.17, 2 ** -maxStops / Math.min(...gains[i]))
    const high = Math.min(2 ** 0.17, 2 ** maxStops / Math.max(...gains[i]))
    for (let r = 0; r < field.length; r++) field[r] = Math.max(low, Math.min(high, 2 ** field[r]))
  }
  // Preserve the globally balanced result if the local field offers only
  // sub-quantisation changes or trades dark noise for bright colour errors.
  let total = 0,
    reduction = 0
  for (const [i, a] of views.entries()) {
    const j = (i + 1) % views.length
    const b = views[j]
    for (let k = 0; k < a.score.length; k++) {
      if (Math.min(a.score[k], b.score[k]) < 0.09 || a.samples[3 * k] < 0 || b.samples[3 * k] < 0) continue
      const u = atVertex(fields[i], a, k)
      const v = atVertex(fields[j], b, k)
      for (let c = 0; c < 3; c++) {
        const x = a.samples[3 * k + c] * gains[i][c]
        const y = b.samples[3 * k + c] * gains[j][c]
        reduction +=
          Math.abs(Math.min(255, x) - Math.min(255, y)) - Math.abs(Math.min(255, x * u) - Math.min(255, y * v))
        total++
      }
    }
  }
  return reduction > 0.1 * total ? fields : undefined
}

// The worker owns the transferred buffers. Use pixel centres in the parent
// camera for every crop, once per distinct array, preserving the matte.
export function correctExposure(views: Projection[]) {
  const gains = exposureGains(views)
  const fields = illumination(views, gains)
  const seen = new Set<Uint8ClampedArray>()
  for (const [i, projection] of views.entries()) {
    const { view, samples } = projection
    const gain = gains[i]
    const field = fields?.[i]
    if (gain.every((g) => g === 1) && !field) continue
    for (let k = 0; k < samples.length; k += 3) {
      if (samples[k] < 0) continue
      const brightness = field ? atVertex(field, projection, k / 3) : 1
      for (let c = 0; c < 3; c++) samples[k + c] = Math.min(255, samples[k + c] * gain[c] * brightness)
    }
    for (const image of [view, view.portrait, ...(view.details ?? [])]) {
      if (!image || seen.has(image.pixels)) continue
      const { pixels } = image
      seen.add(pixels)
      const crop = 'size' in image
      const stride = 4 * (crop ? image.size : image.width)
      const step = crop ? 1 / image.scale : 1
      const left = crop ? image.left : 0
      const top = crop ? image.top : 0
      for (let start = 0; start < pixels.length; start += stride) {
        const y = top + (start / stride + 0.5) * step
        for (let k = start; k < start + stride; k += 4) {
          const x = left + ((k - start) / 4 + 0.5) * step
          const light = field ? multiplier(field, projection, x, y) : 1
          pixels[k] *= gain[0] * light
          pixels[k + 1] *= gain[1] * light
          pixels[k + 2] *= gain[2] * light
        }
      }
    }
  }
}
