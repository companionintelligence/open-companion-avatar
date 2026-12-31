type Observation = { view: { sin: number; cos: number }; samples: Float32Array; score: Float32Array }

// Three 16-bit integers stored exactly in a FLOAT VEC4. Each contains the
// measured sRGB intercept and a signed first-order azimuthal coefficient.
// The third component also stores the number of usable observations
// in bits 16–23. W is directional fit confidence.
export const decodeSplat = (packed: number) => [packed & 255, ((packed >> 8) & 255) - 128]

// A scan has nearly horizontal baselines. Fit one directional component
// along each surface's horizontal tangent rather than inventing illumination
// above and below it. Use the visibility / outlier scores from atlas fitting.
export function fitSplats(views: Observation[], normals: Float32Array) {
  const out = new Float32Array((normals.length / 3) * 4)
  const x = new Float64Array(3),
    y = new Float64Array(3)
  for (let i = 0; i < normals.length / 3; i++) {
    const j = i * 3,
      nx = normals[j],
      nz = normals[j + 2]
    const length = Math.hypot(nx, nz)
    let seen = 0
    for (const { samples, score } of views) if (samples[j] >= 0 && score[i] >= 0.005) seen++
    const support = Math.min(255, seen) * 65536
    out[4 * i + 2] = support
    if (length < 0.2) continue
    x.fill(0)
    y.fill(0)
    let sum = 0,
      u = 0,
      uu = 0,
      energy = 0
    for (const { view, samples, score } of views) {
      if (samples[j] < 0 || score[i] < 0.005 || nx * view.sin + nz * view.cos <= 0.08) continue
      const w = Math.sqrt(Math.min(1, score[i]))
      const t = (nz * view.sin - nx * view.cos) / length
      sum += w
      u += w * t
      uu += w * t * t
      for (let k = 0; k < 3; k++) {
        const value = samples[j + k]
        x[k] += w * value
        y[k] += w * t * value
        energy += w * value * value
      }
    }
    if (sum < 0.35) continue
    const variance = Math.max(0, uu - (u * u) / sum)
    if (variance < 0.012) continue
    let error = energy
    for (let k = 0; k < 3; k++) {
      const slope = Math.min(48, Math.max(-48, (y[k] - (u * x[k]) / sum) / (variance + 0.085)))
      const base = (x[k] - slope * u) / sum
      out[4 * i + k] = Math.round(Math.min(255, Math.max(0, base))) + 256 * (128 + Math.round(slope))
      error -= (x[k] * x[k]) / sum + 2 * slope * (y[k] - (u * x[k]) / sum) - slope * slope * variance
    }
    out[4 * i + 2] += support
    // High variance after the fit generally means occlusion, e.g. an arm
    // crossing a shirt. Let the high-frequency atlas win in those regions.
    out[4 * i + 3] = Math.min(1, variance / 0.16, sum / 1.4) / (1 + Math.max(0, error) / (3 * sum * 360))
  }
  return out
}
