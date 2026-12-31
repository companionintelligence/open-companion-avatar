// A welded edge can belong to different photographs, or two different
// resolution crops of one view. Pair the two sides by the original vertex
// ids, even when their UVs run in opposite directions.
export function levelSeams(
  pixels: Uint8ClampedArray,
  size: number,
  welded: Uint32Array,
  split: Uint32Array,
  uv: ArrayLike<number>,
  scratch = new Uint32Array(size * size)
) {
  // Sparse corrections in a narrow band around the cuts. Reuse the
  // dilation queue as a texel -> band index table. Zero means untouched.
  scratch.fill(0)
  const limit = Math.min(scratch.length, 1 << 20)
  const texels = new Uint32Array(limit)
  const correction = new Float32Array(limit * 3)
  const cuts: number[] = []
  let count = 1
  const insert = (pixel: number) => {
    if (scratch[pixel]) return scratch[pixel]
    if (count >= limit) return 0
    texels[count] = pixel
    return (scratch[pixel] = count++)
  }
  let n = 0
  for (const v of welded) n = Math.max(n, v + 1)
  const pending = new Map<number, number>()
  const next = (i: number) => (i % 3 === 2 ? i - 2 : i + 1)
  const center = (a: number, t: number, b: number) => (a + (b - a) * t) * size
  // Store only split edges. Sample them at subtexel resolution during
  // each pass rather than allocating eight records per contact.
  const support = new Uint32Array(32)
  const factors = new Float32Array(32)
  const footprint = (a: number, b: number, t: number, start: number, scale: number) => {
    const x = center(uv[2 * a], t, uv[2 * b]) / scale - 0.5
    const y = center(uv[2 * a + 1], t, uv[2 * b + 1]) / scale - 0.5
    const col = Math.floor(x),
      row = Math.floor(y)
    if (col < 0 || row < 0 || (col + 2) * scale > size || (row + 2) * scale > size) return false
    for (let j = 0; j < 4; j++) {
      const origin = ((row + (j >> 1)) * size + col + (j & 1)) * scale
      const w = (j & 1 ? x - col : 1 - x + col) * (j & 2 ? y - row : 1 - y + row)
      for (let y = 0; y < scale; y++)
        for (let x = 0; x < scale; x++) {
          const pixel = origin + y * size + x
          factors[start] = ((start >= 4 * scale * scale ? -1 : 1) * w) / (scale * scale)
          if (w) {
            if (!pixels[4 * pixel + 3]) return false
            support[start] = insert(pixel)
            if (!support[start]) return false
          }
          start++
        }
    }
    return true
  }
  const length = (a: number, b: number) => size * Math.hypot(uv[2 * a] - uv[2 * b], uv[2 * a + 1] - uv[2 * b + 1])
  for (let i = 0; i < welded.length; i++) {
    const j = next(i)
    const key = welded[i] * n + welded[j]
    const reverse = welded[j] * n + welded[i]
    const back = pending.get(reverse)
    if (back === undefined) {
      pending.set(key, i)
      continue
    }
    pending.delete(reverse)
    const a = split[i],
      b = split[j],
      c = split[next(back)],
      d = split[back]
    if (a === c && b === d) continue
    cuts.push(a, b, c, d, Math.max(2, Math.ceil(Math.max(length(a, b), length(c, d))) * 2))
  }
  pending.clear()
  // Project each RGB discrepancy onto the two bilinear footprints.
  // Solve coarse-to-fine so the correction reaches the wider mip footprint
  // before fitting the native texels. Reverse both sweeps on the next
  // iteration to avoid favouring one side of three-chart junctions. Finish
  // on the native grid to retain details in close-ups.
  const pairs = 7
  for (let pass = 0; pass < 2 * pairs + 8; pass++) {
    const scale = pass < 2 * pairs && pass % 2 === 0 ? 2 : 1
    const reverse = pass < 2 * pairs ? pass % 4 === 1 || pass % 4 === 2 : pass % 2 === 0
    const side = 4 * scale * scale
    for (let i = 0; i < cuts.length; i += 5) {
      const base = reverse ? cuts.length - 5 - i : i
      const steps = cuts[base + 4]
      for (let j = 0; j <= steps; j++) {
        const t = reverse ? 1 - j / steps : j / steps
        if (
          !footprint(cuts[base], cuts[base + 1], t, 0, scale) ||
          !footprint(cuts[base + 2], cuts[base + 3], t, side, scale)
        )
          continue
        let norm = 0
        for (let k = 0; k < side * 2; k++) norm += factors[k] * factors[k]
        for (let ch = 0; ch < 3; ch++) {
          let residual = 0
          for (let k = 0; k < side * 2; k++) {
            const id = support[k]
            residual += factors[k] * (pixels[4 * texels[id] + ch] + correction[3 * id + ch])
          }
          const delta = (0.67 * residual) / norm
          for (let k = 0; k < side * 2; k++) {
            const index = 3 * support[k] + ch
            correction[index] = Math.max(-44, Math.min(44, correction[index] - delta * factors[k]))
          }
        }
      }
    }
  }
  const seeds = count
  // Extend the correction, never the colour itself. Screened harmonic
  // interpolation preserves the original image gradient across the join.
  const offsets = [-1, 1, -size, size]
  let first = 1
  for (let band = 0; band < 7 && first < count; band++) {
    const end = count
    for (let i = first; i < end; i++) {
      const p = texels[i]
      if (p < size || p >= size * (size - 1) || p % size === 0 || p % size === size - 1) continue
      for (const step of offsets) if (pixels[4 * (p + step) + 3]) insert(p + step)
    }
    first = end
  }
  for (let iteration = 0; iteration < 6; iteration++) {
    for (let j = seeds; j < count; j++) {
      const i = iteration % 2 ? count - 1 - (j - seeds) : j
      const p = texels[i]
      const a = 3 * (scratch[p - 1] || 0),
        b = 3 * (scratch[p + 1] || 0),
        c = 3 * (scratch[p - size] || 0),
        d = 3 * (scratch[p + size] || 0)
      for (let k = 0; k < 3; k++) {
        correction[3 * i + k] = (correction[a + k] + correction[b + k] + correction[c + k] + correction[d + k]) / 4.09
      }
    }
  }
  for (let i = 1; i < count; i++) {
    const p = 4 * texels[i]
    for (let k = 0; k < 3; k++) pixels[p + k] += correction[3 * i + k]
  }
}
