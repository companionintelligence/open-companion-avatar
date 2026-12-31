import { BufferAttribute, BufferGeometry, Vector3 } from 'three'
import { projectDown, type Camera, type Frame, type Surface } from './scanSurface'

// A local colour classifier for the uncertain band around a pose matte.
// Only change a label if the two sides have strong colour separation.
export function matte({ mask, pixels, width, height }: Frame) {
  const r = Math.max(4, Math.round(height * 0.011))
  const offsets = [r, -r, r * width, -r * width]
  const di = Math.round(r * 0.71)
  for (const s of [-di, di]) offsets.push(s + di * width, s - di * width)
  const source = mask.slice()
  for (let y = r; y < height - r; y++)
    for (let x = r; x < width - r; x++) {
      const i = y * width + x
      if (
        source[i - r] === source[i + r] &&
        source[i - r * width] === source[i + r * width] &&
        source[i - r] === source[i - r * width] &&
        source[i] === source[i - r]
      )
        continue
      let inside = Infinity,
        outside = Infinity
      for (const step of offsets) {
        const j = i + step
        // Skip samples parallel to, or inside, the uncertain boundary band.
        const inset = Math.max(2, Math.round(r * 0.42))
        if (
          source[j - inset] !== source[j] ||
          source[j + inset] !== source[j] ||
          source[j - inset * width] !== source[j] ||
          source[j + inset * width] !== source[j]
        )
          continue
        let diff = 0
        for (let c = 0; c < 3; c++) diff += (pixels[i * 4 + c] - pixels[j * 4 + c]) ** 2
        if (source[j]) inside = Math.min(inside, diff)
        else outside = Math.min(outside, diff)
      }
      if (outside === Infinity || inside === Infinity) continue
      if (outside > 3 * inside + 1500) mask[i] = 1
      if (inside > 3 * outside + 1500) mask[i] = 0
    }
}

// Patch matching in a tangent plane, independent of any canonical body.
// Reject points projected outside the matte or behind a nearer surface.
function depth(view: Camera, xyz: Float32Array) {
  const buffer = new Float32Array(512 * 512).fill(-10)
  for (let i = 0; i < xyz.length; i += 3) {
    const x = xyz[i],
      z = xyz[i + 2],
      d = view.sin * x + view.cos * z
    const scale = 215 / (1 - d / view.distance)
    const u = Math.round(256 + scale * (view.cos * x - view.sin * z)),
      v = Math.round(256 + (view.verticalScale ? 215 : scale) * (0.89 - xyz[i + 1]))
    for (let y = v - 1; y <= v + 1; y++)
      for (let x = u - 1; x <= u + 1; x++) {
        const j = y * 512 + x
        buffer[j] = Math.max(d, buffer[j])
      }
  }
  return buffer
}

function luminance(v: Camera, x: number, y: number, z: number) {
  const f = v.scale / (1 - (v.sin * x + v.cos * z) / v.distance)
  const u = v.cx + f * (x * v.cos - z * v.sin),
    w = v.cy + projectDown(0.89 - y, f, v.verticalScale)
  if (u < 0 || u >= v.width || w < 0 || w >= v.height) return -1
  const pixel = Math.floor(w) * v.width + Math.floor(u)
  if (!v.mask[pixel]) return -1
  const k = pixel * 4
  return (v.pixels[k] + 2 * v.pixels[k + 1] + v.pixels[k + 2]) * 0.25
}

const offsets = [0, 0, 1, 0, -1, 0, 0, 1, 0, -1, 1, 1, -1, -1, -1, 1, 1, -1]
const samples = offsets.length / 2
function error(views: Camera[], point: Vector3, u: Vector3, v: Vector3, patch: Float32Array) {
  let total = 0
  for (let i = 0; i < views.length; i++) {
    let mean = 0,
      square = 0
    for (let j = 0; j < samples; j++) {
      const a = offsets[2 * j],
        b = offsets[2 * j + 1]
      const value = luminance(
        views[i],
        point.x + a * u.x + b * v.x,
        point.y + a * u.y + b * v.y,
        point.z + a * u.z + b * v.z
      )
      if (value < 0) return Infinity
      mean += value
      square += value * value
      patch[i * samples + j] = value
    }
    mean /= samples
    if (i === 0 && square / samples - mean * mean < 42) return Infinity
    // Remove most of the exposure difference but preserve the absolute
    // signal on linear ramps where mean subtraction alone loses all depth.
    for (let j = 0; j < samples; j++) {
      const k = i * samples + j
      patch[k] -= 0.85 * mean
      if (i) total += Math.min(2500, (patch[k] - patch[j]) ** 2)
    }
  }
  return total / (samples * (views.length - 1))
}

export function stereo(surface: Surface, cameras: Camera[]) {
  const { positions, indices } = surface
  const geometry = new BufferGeometry()
  geometry.setIndex(new BufferAttribute(indices, 1))
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.computeVertexNormals()
  const normals = geometry.attributes.normal
  const z = cameras.map((view) => depth(view, positions))
  const offsets = new Float32Array(positions.length / 3)
  const n = new Vector3(),
    u = new Vector3(),
    v = new Vector3(),
    point = new Vector3(),
    q = new Vector3()
  const patch = new Float32Array(samples * 3)
  let matches = 0
  for (let i = 0; i < offsets.length; i++) {
    point.fromArray(positions, i * 3)
    n.fromBufferAttribute(normals, i)
    const visible: { view: Camera; score: number }[] = []
    for (let j = 0; j < cameras.length; j++) {
      const view = cameras[j],
        { sin, cos, distance } = view
      const score = n.x * sin + n.z * cos
      if (score < 0.57) continue
      const d = sin * point.x + cos * point.z
      const scale = 215 / (1 - d / distance)
      const col = Math.round(256 + scale * (cos * point.x - sin * point.z)),
        row = Math.round(256 + (view.verticalScale ? 215 : scale) * (0.89 - point.y))
      if (z[j][row * 512 + col] > d + 0.018) continue
      visible.push({ view, score })
    }
    if (visible.length < 3) continue
    const views = visible
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((p) => p.view)
    u.set(n.z, 0, -n.x).normalize().multiplyScalar(0.006)
    v.crossVectors(n, u)
    const base = error(views, point, u, v, patch)
    if (!Number.isFinite(base) || base < 24) continue
    let best = base,
      shift = 0
    for (let s = -0.012; s <= 0.0081; s += 0.002) {
      if (Math.abs(s) < 0.001) continue
      const value = error(views, q.copy(point).addScaledVector(n, s), u, v, patch) + s * s * 180000
      if (value < best) {
        best = value
        shift = s
      }
    }
    if (best < 0.55 * base && best < 240) {
      matches++
      offsets[i] = shift
    }
  }
  // Regularise neighbouring displacements so an isolated match cannot
  // pull a triangle through the surface.
  const sum = new Float32Array(offsets.length),
    count = new Uint16Array(offsets.length)
  for (let pass = 0; pass < 3; pass++) {
    sum.set(offsets)
    count.fill(1)
    for (let j = 0; j < indices.length; j++) {
      const a = indices[j],
        b = indices[j % 3 === 2 ? j - 2 : j + 1]
      sum[a] += offsets[b]
      count[a]++
    }
    for (let j = 0; j < offsets.length; j++) offsets[j] = sum[j] / count[j]
  }
  for (let i = 0; i < offsets.length; i++) {
    for (let k = 0; k < 3; k++) positions[i * 3 + k] += offsets[i] * normals.getComponent(i, k)
  }
  return matches
}
