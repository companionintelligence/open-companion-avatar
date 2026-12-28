import { BufferAttribute, BufferGeometry } from 'three'
import { projectDown, type Camera, type Surface } from './scanSurface'
import { depthBuffer } from './scanTiles'

// Intersection of a projected surface normal with a stable foreground
// boundary. Ignore interior projections, clipped views and thin stray labels.
function boundary(c: Camera, x: number, y: number, du: number, dv: number) {
  const { width, height, mask } = c
  const pixel = 1 / Math.hypot(du, dv)
  const sample = (offset: number) => {
    const u = Math.floor(x + offset * du)
    const v = Math.floor(y + offset * dv)
    return u >= 0 && u < width && v >= 0 && v < height ? mask[u + v * width] : -1
  }
  const sign = sample(0) ? 1 : -1
  const step = pixel * sign
  const margin = Math.max(0.003, 1.6 * pixel)
  for (let t = 0; Math.abs(t) < 0.016; t += step) {
    if (sample(t + step) !== (sign > 0 ? 0 : 1)) continue
    const at = t + step * 0.5
    if (sample(at - margin) === 1 && sample(at + margin) === 0) return at
  }
}

// The coarse hull trims outliers before stereo. Return to the full-size
// mattes afterwards. Only visible, grazing surfaces constrain the fit.
// Solve for a smooth normal displacement field on the connected mesh
// rather than moving vertices independently in each camera projection.
export function fitContours({ positions: p, indices }: Surface, cameras: Camera[]) {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(p, 3))
  g.setIndex(new BufferAttribute(indices, 1))
  g.computeVertexNormals()
  const normals = g.attributes.normal.array
  const n = p.length / 3
  const target = new Float32Array(n),
    confidence = new Float32Array(n)
  const columns = new Float32Array(n),
    rows = new Float32Array(n),
    depth = new Float32Array(n)
  const size = 512
  for (const c of cameras) {
    const { cos, sin, scale, cx, cy, verticalScale, distance } = c
    const units = 222 / scale
    for (let i = 0; i < n; i++) {
      const a = i * 3
      const d = (depth[i] = p[a] * sin + p[a + 2] * cos)
      const f = scale / (1 - d / distance)
      columns[i] = 256 + units * f * (p[a] * cos - p[a + 2] * sin)
      rows[i] = 256 + units * projectDown(0.89 - p[a + 1], f, verticalScale)
    }
    const z = depthBuffer(size, columns, rows, depth, indices)
    for (let i = 0; i < n; i++) {
      const a = i * 3,
        nx = normals[a],
        ny = normals[a + 1],
        nz = normals[a + 2]
      const down = 0.89 - p[a + 1]
      const along = nx * sin + nz * cos
      const facing =
        along - (nx * p[a] + nz * p[a + 2] - ny * (verticalScale ? Math.max(0, down - 0.45) : down)) / distance
      if (Math.abs(facing) > 0.24) continue
      const col = Math.round(columns[i]),
        row = Math.round(rows[i])
      if (col < 0 || col >= size || row < 0 || row >= size || z[row * size + col] > depth[i] + 0.021) continue
      const f = scale / (1 - depth[i] / distance)
      const u = (columns[i] - 256) / units
      const v = (rows[i] - 256) / units
      const du = f * (nx * cos - nz * sin) + (u * along) / (distance - depth[i])
      const dv =
        verticalScale && down < 0.45
          ? -verticalScale * ny
          : -f * ny + ((v - 0.45 * (verticalScale ?? 0)) * along) / (distance - depth[i])
      const delta = boundary(c, cx + u, cy + v, du, dv)
      if (delta === undefined) continue
      const weight = (1 - (facing / 0.24) ** 2) ** 2 / (1 + (delta / 0.011) ** 2)
      target[i] += weight * delta
      confidence[i] += weight
    }
  }
  const shift = new Float32Array(n)
  const total = new Float32Array(n)
  const degrees = new Float32Array(n)
  const edge = new Float32Array(indices.length)
  for (let j = 0; j < indices.length; j++) {
    const a = indices[j],
      b = indices[j % 3 === 2 ? j - 2 : j + 1]
    const d =
      normals[3 * a] * normals[3 * b] +
      normals[3 * a + 1] * normals[3 * b + 1] +
      normals[3 * a + 2] * normals[3 * b + 2]
    degrees[a] += edge[j] = Math.max(0, d) ** 2
  }
  // Damped Jacobi steps keep disconnected patches independent. The zero
  // prior is stronger for moving subjects, whose poses can differ.
  const prior = cameras[0].moving ? 0.42 : 0.12
  for (let pass = 0; pass < 10; pass++) {
    total.fill(0)
    for (let j = 0; j < indices.length; j++) {
      const a = indices[j],
        b = indices[j % 3 === 2 ? j - 2 : j + 1]
      total[a] += edge[j] * shift[b]
    }
    for (let i = 0; i < n; i++) shift[i] = (target[i] + 0.5 * total[i]) / (confidence[i] + prior + 0.5 * degrees[i])
  }
  for (let i = 0; i < n; i++) {
    const delta = Math.max(-0.007, Math.min(0.007, shift[i]))
    for (let k = 3 * i; k < 3 * i + 3; k++) p[k] += delta * normals[k]
  }
}
