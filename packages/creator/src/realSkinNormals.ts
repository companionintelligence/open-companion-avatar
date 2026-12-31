import { BufferAttribute, type BufferGeometry } from 'three'

// A position-only blend shape leaves the highlights of closed lids and an open
// smile in their neutral pose. Export normal deltas for the same 66 channels.
// Sum the change in the area-weighted incident triangle normals. This retains
// the smoothed rest normals at the UV cuts, and keeps unchanged entries zero.
export function animateSkinNormals(g: BufferGeometry) {
  const count = g.attributes.position.count
  const index = g.index!.array
  const position = g.attributes.position.array
  const normals = g.attributes.normal.array
  const sums = new Float32Array(3 * count)
  const posed = new Float32Array(3 * count)
  const changed = new Uint8Array(count)
  const points = new Map<string, number>()
  const group = new Uint32Array(count)
  for (let i = 0; i < count; i++) {
    const k = 3 * i
    const key = position[k] + ',' + position[k + 1] + ',' + position[k + 2]
    if (!points.has(key)) points.set(key, k)
    group[i] = points.get(key)!
  }

  function addFaces(out: Float32Array, data: ArrayLike<number>, sign: number, all = false) {
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i],
        b = index[i + 1],
        c = index[i + 2]
      if (!all && !changed[a] && !changed[b] && !changed[c]) continue
      const x = 3 * a,
        y = 3 * b,
        z = 3 * c
      const ux = data[y] - data[x],
        uy = data[y + 1] - data[x + 1],
        uz = data[y + 2] - data[x + 2]
      const vx = data[z] - data[x],
        vy = data[z + 1] - data[x + 1],
        vz = data[z + 2] - data[x + 2]
      const nx = sign * (uy * vz - uz * vy),
        ny = sign * (uz * vx - ux * vz),
        nz = sign * (ux * vy - uy * vx)
      for (let j = i; j < i + 3; j++) {
        const v = group[index[j]]
        out[v] += nx
        out[v + 1] += ny
        out[v + 2] += nz
      }
    }
  }
  addFaces(sums, position, 1, true)
  const delta = new Float32Array(sums.length)
  g.morphAttributes.normal = g.morphAttributes.position!.map((attr) => {
    const result = new BufferAttribute(new Float32Array(3 * count), 3)
    result.name = attr.name
    const d = attr.array
    for (let k = 0; k < 3 * count; k += 3) {
      changed[k / 3] = d[k] || d[k + 1] || d[k + 2] ? 1 : 0
      posed[k] = position[k] + d[k]
      posed[k + 1] = position[k + 1] + d[k + 1]
      posed[k + 2] = position[k + 2] + d[k + 2]
    }
    delta.fill(0)
    addFaces(delta, position, -1)
    addFaces(delta, posed, 1)
    for (let i = 0; i < count; i++) {
      const v = group[i],
        k = 3 * i
      if (!delta[v] && !delta[v + 1] && !delta[v + 2]) continue
      const a = sums[v],
        b = sums[v + 1],
        c = sums[v + 2]
      const x = a + delta[v],
        y = b + delta[v + 1],
        z = c + delta[v + 2]
      const before = Math.hypot(a, b, c),
        after = Math.hypot(x, y, z)
      if (before < 1e-11 || after < 1e-11) continue
      const dx = x / after - a / before,
        dy = y / after - b / before,
        dz = z / after - c / before
      const amount = Math.hypot(dx, dy, dz)
      if (amount < 0.001) continue
      // Thin folded lips can reverse individual triangles under extreme shapes.
      // Cap their influence instead of turning the specular lobe inside out.
      const strength = Math.min(0.87, 0.76 / amount)
      const nx = normals[k] + strength * dx,
        ny = normals[k + 1] + strength * dy,
        nz = normals[k + 2] + strength * dz
      const length = Math.hypot(nx, ny, nz)
      result.setXYZ(
        i,
        nx / length - normals[k],
        ny / length - normals[k + 1],
        nz / length - normals[k + 2],
      )
    }
    return result
  })
}
