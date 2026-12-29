import bindings from '../real/face-bindings.json'
import { Vector3 } from 'three'

// The 468 triangle correspondences were measured on the bundled neutral heads.
// Each displacement component is stored in 0.01 mm units. No photo coordinates
// are needed when reopening a recipe or changing its hairstyle or cosmetics.
export function anchors(points: Float32Array) {
  return bindings.map(([a, b, c, u, v]) => {
    const axis = (i: number) =>
      (points[3 * a + i] * u + points[3 * b + i] * v + points[3 * c + i] * (10000 - u - v)) / 10000
    return new Vector3(axis(0), axis(1), axis(2))
  })
}
const smooth = (v: number) => {
  const t = Math.min(1, Math.max(0, v))
  return t * t * (3 - 2 * t)
}
// The solver needs positions only at triangles observed by the landmark
// model. Apply exactly the same field to this subset during each iteration.
const observed = Array.from(new Set(bindings.flatMap(([a, b, c]) => [a, b, c])))
export function displacedAnchors(points: Float32Array, offsets: readonly number[]) {
  return anchors(displace(points.slice(), offsets, observed))
}
export function deformFace(points: Float32Array, offsets: readonly number[]) {
  return displace(points, offsets)
}
function displace(points: Float32Array, offsets: readonly number[], subset?: number[]) {
  const fixed = anchors(points)
  const y0 = points[13606 * 3 + 1],
    z0 = points[13606 * 3 + 2]
  const p = new Vector3()
  function field(x: number, y: number, z: number) {
    const vertical = y - y0,
      depth = z - z0
    // A broad support on the jaw and brow avoids a ridge at the temple.
    // The small kernel around the nose and lips keeps their local relief.
    const detail =
      smooth((0.053 - Math.abs(x)) / 0.027) * smooth((0.066 - Math.abs(vertical + 0.023)) / 0.029)
    const size = 0.019 - 0.0105 * detail
    const r2 = size * size
    let mass = 0.007,
      a = 0,
      b = 0,
      c = 0
    for (let i = 0; i < fixed.length; i++) {
      const q = fixed[i]
      const dx = x - q.x,
        dy = y - q.y,
        dz = z - q.z
      const d = (dx * dx + dy * dy + 0.55 * dz * dz) / r2
      if (d > 13) continue
      const w = Math.exp(-0.5 * d)
      mass += w
      a += w * offsets[i * 3]
      b += w * offsets[i * 3 + 1]
      c += w * offsets[i * 3 + 2]
    }
    // Fade into a continuous, unmodified neck and posterior cranium.
    const falloff =
      smooth((vertical + 0.139) / 0.035) *
      smooth((0.094 - vertical) / 0.046) *
      smooth((depth + 0.077) / 0.055)
    return new Vector3(a, b, c).multiplyScalar((falloff * 0.00001) / mass)
  }
  const eyes = [new Vector3(), new Vector3()]
  for (const [i, k] of [
    [33, 133],
    [263, 362],
  ].entries()) {
    const center = eyes[i].copy(fixed[k[0]]).lerp(fixed[k[1]], 0.5)
    center.z = z0 + 0.008
  }
  const shifts = eyes.map((v) => field(v.x, v.y, v.z))
  const mid = fixed[13].clone().lerp(fixed[14], 0.5)
  const mouth = field(mid.x, mid.y, mid.z)
  const count = subset?.length ?? points.length / 3
  for (let k = 0; k < count; k++) {
    const i = 3 * (subset ? subset[k] : k)
    p.fromArray(points, i)
    if (p.y < y0 - 0.139 || p.y > y0 + 0.094 || p.z < z0 - 0.077) continue
    const d = field(p.x, p.y, p.z)
    const side = p.x < 0 ? 0 : 1
    // Keep eyeballs and opposing lid margins in a common local frame.
    const eye = eyes[side]
    const socket = Math.hypot((p.x - eye.x) * 0.75, p.y - eye.y, (p.z - eye.z) * 0.58)
    const lips = Math.hypot((p.x - mid.x) * 0.5, p.y - mid.y, (p.z - mid.z) * 0.44)
    d.lerp(shifts[side], smooth((0.026 - socket) / 0.013))
    d.lerp(mouth, smooth((0.019 - lips) / 0.012) * 0.84)
    p.add(d).toArray(points, i)
  }
  return points
}
