import { projectDown, type Camera, type Surface } from './scanSurface'

// Render texture coordinates rather than colours. Every observed pixel
// can vote on exactly one visible surface. Rasterize in capture space,
// retaining subpixel UVs through the split edges of the final atlas.
function coverage(
  { positions: p, indices }: Surface,
  split: Uint32Array,
  uv: ArrayLike<number>,
  c: Camera,
  depth: Float32Array,
  u: Float32Array,
  v: Float32Array
) {
  const n = p.length / 3
  const cols = new Float32Array(n),
    rows = new Float32Array(n),
    zs = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const k = i * 3
    const d = (zs[i] = c.sin * p[k] + c.cos * p[k + 2])
    const f = c.scale / (1 - d / c.distance)
    // Calibration uses pixel indices. The first centre is (0,0).
    cols[i] = c.cx + f * (p[k] * c.cos - p[k + 2] * c.sin)
    rows[i] = c.cy + projectDown(0.89 - p[k + 1], f, c.verticalScale)
  }
  depth.fill(-10, 0, c.width * c.height)
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      d = indices[i + 2]
    const x0 = cols[a],
      y0 = rows[a],
      dx = cols[b] - x0,
      dy = rows[b] - y0,
      ex = cols[d] - x0,
      ey = rows[d] - y0
    const det = dx * ey - dy * ex
    if (Math.abs(det) < 1e-5) continue
    const x1 = Math.max(0, Math.ceil(Math.min(x0, cols[b], cols[d])))
    const x2 = Math.min(c.width - 1, Math.floor(Math.max(x0, cols[b], cols[d])))
    const y1 = Math.max(0, Math.ceil(Math.min(y0, rows[b], rows[d])))
    const y2 = Math.min(c.height - 1, Math.floor(Math.max(y0, rows[b], rows[d])))
    const m = split[i] * 2,
      n = split[i + 1] * 2,
      q = split[i + 2] * 2
    for (let y = y1; y <= y2; y++)
      for (let x = x1; x <= x2; x++) {
        const s = ((x - x0) * ey - (y - y0) * ex) / det
        const t = (dx * (y - y0) - dy * (x - x0)) / det
        if (s < 0 || t < 0 || s + t > 1) continue
        const k = y * c.width + x
        const wa = (1 - s - t) / (c.distance - zs[a])
        const wb = s / (c.distance - zs[b])
        const wc = t / (c.distance - zs[d])
        const inv = 1 / (wa + wb + wc)
        const z = (wa * zs[a] + wb * zs[b] + wc * zs[d]) * inv
        if (depth[k] >= z) continue
        depth[k] = z
        u[k] = (wa * uv[m] + wb * uv[n] + wc * uv[q]) * inv
        v[k] = (wa * uv[m + 1] + wb * uv[n + 1] + wc * uv[q + 1]) * inv
      }
  }
}

// Fit a low-frequency RGB residual to the current texture. One observation
// per camera per cell prevents a close or foreshortened patch dominating.
// A bounded influence function reduces ghosting at eyes and fabric edges.
// No per-view images survive the worker.
export function fitRadiance(
  pixels: Uint8ClampedArray,
  size: number,
  mesh: Surface,
  split: Uint32Array,
  uv: ArrayLike<number>,
  cameras: Camera[]
) {
  if (cameras.length < 2) return
  const side = Math.max(4, Math.floor(size / 4)),
    cells = side * side
  const sums = new Float32Array(4 * cells),
    seen = new Uint8Array(cells)
  const local = new Float32Array(4 * cells),
    active = new Uint32Array(cells)
  const area = Math.max(...cameras.map((c) => c.width * c.height))
  const depth = new Float32Array(area),
    u = new Float32Array(area),
    v = new Float32Array(area)
  for (const c of cameras) {
    coverage(mesh, split, uv, c, depth, u, v)
    let length = 0
    const { width: w, mask } = c
    for (let i = w + 1; i < w * (c.height - 1) - 1; i++) {
      if (depth[i] < -1 || !mask[i] || !mask[i - 1] || !mask[i + 1] || !mask[i + w] || !mask[i - w]) continue
      const x = u[i] * size - 0.5,
        y = v[i] * size - 0.5
      if (x < 0 || x >= size - 1 || y < 0 || y >= size - 1) continue
      const px = Math.floor(x),
        py = Math.floor(y),
        dx = x - px,
        dy = y - py
      const a = 4 * (py * size + px),
        b = a + 4 * size
      if (!pixels[a + 3] || !pixels[b + 3] || !pixels[a + 7] || !pixels[b + 7]) continue
      const q = 4 * (Math.floor(v[i] * side) * side + Math.floor(u[i] * side))
      if (!local[q + 3]) active[length++] = q
      for (let j = 0; j < 3; j++) {
        const value =
          (1 - dy) * ((1 - dx) * pixels[a + j] + dx * pixels[a + j + 4]) +
          dy * ((1 - dx) * pixels[b + j] + dx * pixels[b + j + 4])
        local[q + j] += c.pixels[4 * i + j] - value
      }
      local[q + 3]++
    }
    for (let i = 0; i < length; i++) {
      const q = active[i],
        count = local[q + 3]
      const r = local[q] / count,
        g = local[q + 1] / count,
        b = local[q + 2] / count
      const weight = Math.sqrt(Math.min(32, count)) / (1 + (r * r + g * g + b * b) / 1300)
      sums[q] += r * weight
      sums[q + 1] += g * weight
      sums[q + 2] += b * weight
      sums[q + 3] += weight
      seen[q >> 2]++
      local[q] = local[q + 1] = local[q + 2] = local[q + 3] = 0
    }
  }
  for (let i = 0; i < cells; i++) {
    const q = i * 4
    const damp = seen[i] >= 2 ? 0.89 / (sums[q + 3] + 0.18) : 0
    for (let k = q; k < q + 3; k++) sums[k] = Math.max(-30, Math.min(30, sums[k] * damp))
  }
  for (let y = 0; y < size; y++) {
    const v = ((y + 0.5) * side) / size - 0.5,
      row = Math.floor(v),
      dy = v - row
    if (row < 0 || row >= side - 1) continue
    for (let x = 0; x < size; x++) {
      const i = 4 * (y * size + x)
      if (!pixels[i + 3]) continue
      const u = ((x + 0.5) * side) / size - 0.5,
        col = Math.floor(u),
        dx = u - col
      if (col < 0 || col >= side - 1) continue
      const q = 4 * (row * side + col)
      for (let k = 0; k < 3; k++) {
        const a = q + k,
          b = q + k + 4 * side
        pixels[i + k] +=
          (1 - dy) * ((1 - dx) * sums[a] + dx * sums[a + 4]) + dy * ((1 - dx) * sums[b] + dx * sums[b + 4])
      }
    }
  }
}
