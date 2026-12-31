// Images have already been projected into a common UV island. A residual
// error of even two texels can erase a mole or split it into a pair. Match
// local contrast against the most complete frontal observation before the
// colour consensus pass. No optical flow or source imagery is stored.
export function alignPortraitDetails(
  samples: Float32Array[],
  anchor: number,
  width: number,
  height: number,
) {
  if (samples.length < 2) return
  const step = 12
  const stride = Math.ceil(width / step) + 1
  const nodes = stride * (Math.ceil(height / step) + 1)
  const count = width * height
  function detail(data: Float32Array) {
    const band = new Float32Array(count)
    const lum = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      const k = 4 * i
      if (data[k + 3] > 0.15) lum[i] = (data[k] + 2 * data[k + 1] + data[k + 2]) * 0.25
    }
    for (let y = 2; y < height - 2; y++)
      for (let x = 2; x < width - 2; x++) {
        const i = x + y * width
        if (lum[i] && lum[i - 2] && lum[i + 2] && lum[i - 2 * width] && lum[i + 2 * width])
          band[i] =
            lum[i] - 0.25 * (lum[i - 2] + lum[i + 2] + lum[i - 2 * width] + lum[i + 2 * width])
      }
    return band
  }
  const reference = detail(samples[anchor])
  for (let view = 0; view < samples.length; view++) {
    if (view === anchor) continue
    const data = samples[view]
    const target = detail(data)
    const u = new Float32Array(nodes)
    const v = new Float32Array(nodes)
    // Normalized correlation over overlapping squares. Reject weak texture,
    // competing matches and blocks where no shift is already a good fit.
    for (let y = 24; y < height - 15; y += step)
      for (let x = 24; x < width - 15; x += step) {
        const i = y * width + x
        if (data[i * 4 + 3] < 0.15 || samples[anchor][i * 4 + 3] < 0.15) continue
        let best = 0,
          runner = 0,
          stationary = 0,
          dx = 0,
          dy = 0
        for (let b = -3; b <= 3; b++)
          for (let a = -3; a <= 3; a++) {
            const d = b * width + a
            let aa = 0,
              ab = 0,
              bb = 0
            for (let row = -12; row <= 12; row += 2) {
              const start = i + row * width
              for (let j = start - 12; j <= start + 12; j += 2) {
                const l = reference[j],
                  r = target[j + d]
                aa += l * l
                bb += r * r
                ab += l * r
              }
            }
            if (Math.min(aa, bb) < 0.004) continue
            const score = ab / Math.sqrt(aa * bb)
            if (!d) stationary = score
            if (score > best) {
              runner = best
              best = score
              dx = a
              dy = b
            } else runner = Math.max(runner, score)
          }
        if (best < 0.59 || best - runner < 0.045 || best - stationary < 0.14) continue
        const j = (y / step) * stride + x / step
        u[j] = dx
        v[j] = dy
      }
    const src = data.slice()
    for (let y = 4; y < height - 4; y++)
      for (let x = 4; x < width - 4; x++) {
        const i = 4 * (x + y * width)
        if (src[i + 3] < 0.15 || samples[anchor][i + 3] < 0.15) continue
        const j = Math.floor(y / step) * stride + Math.floor(x / step)
        const fx = (x % step) / step,
          fy = (y % step) / step
        const blend = (a: Float32Array) =>
          (1 - fy) * ((1 - fx) * a[j] + fx * a[j + 1]) +
          fy * ((1 - fx) * a[j + stride] + fx * a[j + stride + 1])
        const tx = blend(u),
          ty = blend(v)
        if (!tx && !ty) continue
        const dx = Math.floor(tx),
          dy = Math.floor(ty)
        const k = i + 4 * (dx + dy * width),
          l = k + 4 * width
        // Never move confidence or interpolate through a visibility cut.
        if (Math.min(src[k + 3], src[k + 7], src[l + 3], src[l + 7]) < 0.15) continue
        const a = tx - dx,
          b = ty - dy
        for (let c = 0; c < 3; c++)
          data[i + c] =
            (1 - b) * ((1 - a) * src[k + c] + a * src[k + 4 + c]) +
            b * ((1 - a) * src[l + c] + a * src[l + 4 + c])
      }
  }
}
