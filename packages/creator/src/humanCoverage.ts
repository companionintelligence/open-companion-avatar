import type { BufferGeometry } from 'three'
import { project, res, type View } from './humanMask'

// Measure the estimated surface, not its input volume. Rasterize in normalized
// camera coordinates with the same horizontal projection used for texturing.
// A low score can reveal a bad mask, an uneven turn or a reversed sequence.
export function measureCoverage(mesh: BufferGeometry, views: View[]): number[] {
  const size = 192
  const p = mesh.attributes.position
  const index = mesh.index!.array
  const x = new Float32Array(p.count),
    y = new Float32Array(p.count)
  const inside = new Uint8Array(size * size)
  return views.map((view) => {
    inside.fill(0)
    for (let i = 0; i < p.count; i++) {
      x[i] = (0.5 + project(view, p.getX(i), p.getZ(i))) * size - 0.5
      y[i] = p.getY(i) * size - 0.5
    }
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i],
        b = index[i + 1],
        c = index[i + 2]
      const left = Math.max(0, Math.ceil(Math.min(x[a], x[b], x[c])))
      const right = Math.min(size - 1, Math.floor(Math.max(x[a], x[b], x[c])))
      if (right < left) continue
      const low = Math.max(0, Math.ceil(Math.min(y[a], y[b], y[c])))
      const high = Math.min(size - 1, Math.floor(Math.max(y[a], y[b], y[c])))
      const dx = x[b] - x[a],
        dy = y[b] - y[a],
        ex = x[c] - x[a],
        ey = y[c] - y[a]
      const d = dx * ey - dy * ex
      if (Math.abs(d) < 1e-8) continue
      for (let v = low; v <= high; v++) {
        for (let u = left; u <= right; u++) {
          const q = v * size + u
          if (inside[q]) continue
          const px = u - x[a],
            py = v - y[a]
          const s = (px * ey - py * ex) / d,
            t = (dx * py - dy * px) / d
          if (s >= -1e-6 && t >= -1e-6 && s + t <= 1.000001) inside[q] = 1
        }
      }
    }
    let union = 0,
      shared = 0
    for (let v = 0; v < size; v++) {
      const row = Math.round(((v + 0.5) * res) / size) * view.stride
      for (let u = 0; u < size; u++) {
        const foreground = view.field[row + Math.round(((u + 0.5) * res) / size)] > 0
        const model = inside[v * size + u]
        if (model || foreground) union++
        if (model && foreground) shared++
      }
    }
    return shared / Math.max(union, 1)
  })
}
