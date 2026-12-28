import type { PortraitView } from './portraitBake'

// Read the coloured annulus on either side of the pupil, in the local eye
// frame. Highlights, the limbus, lids and oblique views bias the colour.
const mid = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)]
export function estimateIris(views: readonly PortraitView[]) {
  const samples: number[][] = []
  for (const {
    image: { width: w, height: h, data },
    landmarks: p,
    direction,
  } of views) {
    if (direction.z < 0.85 || p.length < 478) continue
    const gap = (i: number, j: number) => Math.hypot(w * (p[i].x - p[j].x), h * (p[i].y - p[j].y))
    for (const [i, upper, lower] of [
      [468, 159, 145],
      [473, 386, 374],
    ]) {
      const r = gap(i + 1, i + 3) / 2
      if (!(r >= 4 && gap(upper, lower) > 0.82 * r)) continue
      const x = p[i].x * w,
        y = p[i].y * h
      const u = ((p[i + 1].x - p[i + 3].x) * w) / (2 * r),
        v = ((p[i + 1].y - p[i + 3].y) * h) / (2 * r)
      const ring: number[][] = []
      for (let b = Math.max(0, Math.floor(y - r)); b < Math.min(h, y + r); b++)
        for (let a = Math.max(0, Math.floor(x - r)); a < Math.min(w, x + r); a++) {
          const dx = (a + 0.5 - x) / r,
            dy = (b + 0.5 - y) / r
          const d = dx * dx + dy * dy
          if (d < 0.29 || d > 0.68 || Math.abs(u * dy - v * dx) > 0.32) continue
          const k = 4 * (w * b + a)
          const rgb = [data[k], data[k + 1], data[k + 2]]
          if (Math.max(...rgb) > 207 || Math.max(...rgb) < 13 || !data[k + 3]) continue
          ring.push(rgb)
        }
      if (ring.length >= 6) samples.push([0, 1, 2].map((c) => mid(ring.map((a) => a[c]))))
    }
  }
  if (!samples.length) return
  const color = [0, 1, 2].map((c) => mid(samples.map((a) => a[c])))
  const gain = Math.min(1.8, Math.max(1, 68 / Math.max(...color)))
  return (
    '#' +
    color
      .map((v) =>
        Math.min(226, Math.round(v * gain))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
