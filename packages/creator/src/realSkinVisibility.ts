import { MathUtils, type BufferGeometry } from 'three'

// Approximate nearby occluders as disks of the same projected area as
// each triangle. Capture broad recesses at the eye socket, nose and ear,
// beyond the one-ring contact shading. Work before head subdivision, so
// new edge vertices interpolate the tint and every morph keeps the bake.
// No directional shadows or world-space lighting go into the vertex colors.
export function bakeSkinVisibility(g: BufferGeometry, eyeY: number) {
  const { color, position, normal } = g.attributes
  if (!color) return
  const index = g.index!.array
  const p = position.array
  const range = 0.029
  const limit = range * range
  const start = eyeY - 0.133
  // Three packed cell coordinates for the metre-scale human rig.
  const cell = (x: number, y: number, z: number) =>
    Math.floor(x / range) + Math.floor(y / range) * 256 + Math.floor(z / range) * 65536
  const buckets = new Map<number, number[]>()
  for (let k = 0; k < index.length; k += 3) {
    const a = 3 * index[k],
      b = 3 * index[k + 1],
      c = 3 * index[k + 2]
    const y = (p[a + 1] + p[b + 1] + p[c + 1]) / 3
    if (y < start - range) continue
    const x = (p[a] + p[b] + p[c]) / 3
    const z = (p[a + 2] + p[b + 2] + p[c + 2]) / 3
    const ax = p[b] - p[a],
      ay = p[b + 1] - p[a + 1],
      az = p[b + 2] - p[a + 2]
    const bx = p[c] - p[a],
      by = p[c + 1] - p[a + 1],
      bz = p[c + 2] - p[a + 2]
    const nx = (ay * bz - az * by) / (2 * Math.PI)
    const ny = (az * bx - ax * bz) / (2 * Math.PI)
    const nz = (ax * by - ay * bx) / (2 * Math.PI)
    const key = cell(x, y, z)
    const group = buckets.get(key) ?? []
    group.push(x, y, z, nx, ny, nz, Math.hypot(nx, ny, nz))
    buckets.set(key, group)
  }
  const neighbours: number[] = []
  for (let x = -1; x <= 1; x++)
    for (let y = -1; y <= 1; y++)
      for (let z = -1; z <= 1; z++) neighbours.push(x + y * 256 + z * 65536)
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i)
    if (y <= start) continue
    const nx = normal.getX(i),
      ny = normal.getY(i),
      nz = normal.getZ(i)
    const key = cell(x, y, z)
    let cover = 0
    for (const offset of neighbours) {
      const discs = buckets.get(key + offset)
      if (!discs) continue
      for (let k = 0; k < discs.length; k += 7) {
        const dx = discs[k] - x,
          dy = discs[k + 1] - y,
          dz = discs[k + 2] - z
        const distance2 = dx * dx + dy * dy + dz * dz
        if (distance2 > limit) continue
        const surface = nx * dx + ny * dy + nz * dz - 0.00018
        if (surface <= 0) continue
        const facing = -(discs[k + 3] * dx + discs[k + 4] * dy + discs[k + 5] * dz)
        if (facing <= 0) continue
        // Cosines of receiver and emitter, with a softened solid angle
        // and a smooth finite radius. Skip the nearest skin already
        // represented in the pore map and contact shading.
        const fade = 1 - distance2 / limit
        cover +=
          (surface * facing * fade * fade) / ((distance2 + 0.000003) * (distance2 + discs[k + 6]))
      }
    }
    const shade =
      0.68 * (1 - Math.exp(-1.84 * cover)) * MathUtils.smoothstep(y, start, start + range)
    color.setXYZ(
      i,
      color.getX(i) * (1 - 0.77 * shade),
      color.getY(i) * (1 - shade),
      color.getZ(i) * (1 - 0.96 * shade),
    )
  }
}
