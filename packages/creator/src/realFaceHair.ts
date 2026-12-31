import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  MathUtils,
  Vector3,
  type BufferAttribute,
  type InterleavedBufferAttribute,
} from 'three'
import type { Portrait } from './portraits'
import { lids } from './realExpressionEyes'

type Attribute = BufferAttribute | InterleavedBufferAttribute
type Anchor = { a: number; b: number; c: number; u: number; v: number; w: number }
type Knot = { base: Anchor; point: Vector3; close?: Vector3 }
type Binding = { base: Anchor; count: number; close?: Vector3 }
const { sin, cos, PI, exp } = Math
const smooth = MathUtils.smoothstep
function noise(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}
function sample(attr: Attribute, { a, b, c, u, v, w }: Anchor) {
  return new Vector3(
    attr.getX(a) * u + attr.getX(b) * v + attr.getX(c) * w,
    attr.getY(a) * u + attr.getY(b) * v + attr.getY(c) * w,
    attr.getZ(a) * u + attr.getZ(b) * v + attr.getZ(c) * w,
  )
}

// Tapered triangular sections remain visible from the side. Each centerline
// knot has a point on the skin. Transfer the same barycentric blend of the
// skin's displacements to all three vertices, including in exported glTF.
function groom(face: BufferGeometry) {
  const geometry = new BufferGeometry()
  const pos: number[] = [],
    rgb: number[] = [],
    indices: number[] = [],
    bindings: Binding[] = []
  const used = new Set<number>()
  function attach(base: Anchor, count: number, close?: Vector3) {
    bindings.push({ base, count, close })
    used.add(base.a)
    used.add(base.b)
    used.add(base.c)
  }
  function strand(path: Knot[], radius: number, color: Color) {
    const end = path.length - 1
    for (let i = 0; i <= end; i++) {
      const { base, point, close } = path[i]
      const t = i / end
      const axis = path[Math.min(i + 1, end)].point
        .clone()
        .sub(path[Math.max(i - 1, 0)].point)
        .normalize()
      const radial = sample(face.attributes.normal, base)
      if (Math.abs(radial.dot(axis)) > 0.96) radial.set(0, 1, 0)
      const side = new Vector3().crossVectors(axis, radial).normalize()
      radial.crossVectors(side, axis).normalize()
      const width = radius * (1 - 0.93 * t ** 1.75)
      const value = 0.67 + 0.47 * t
      const start = pos.length / 3
      for (let j = 0; j < 3; j++) {
        const theta = (2 * PI * j) / 3
        const p = point
          .clone()
          .addScaledVector(radial, width * cos(theta))
          .addScaledVector(side, width * sin(theta))
        pos.push(p.x, p.y, p.z)
        rgb.push(color.r * value, color.g * value, color.b * value)
        if (i) {
          const a = start + j,
            b = start + ((j + 1) % 3)
          indices.push(a - 3, b - 3, a, a, b - 3, b)
        }
      }
      attach(base, 3, close)
    }
  }
  function rim(id: number, offset: Vector3, color: Color, join: boolean) {
    const base = { a: id, b: id, c: id, u: 1, v: 0, w: 0 }
    const p = sample(face.attributes.position, base).add(offset)
    const j = pos.length / 3
    if (join) indices.push(j - 2, j - 1, j, j, j - 1, j + 1)
    pos.push(p.x, p.y, p.z)
    rgb.push(color.r, color.g, color.b)
    attach(base, 1)
  }
  function finish() {
    geometry.setAttribute('position', new Float32BufferAttribute(pos, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(rgb, 3))
    geometry.setIndex(indices)
    geometry.morphAttributes.position = []
    const vertices = Array.from(used)
    for (const delta of face.morphAttributes.position!) {
      if (!vertices.some((i) => delta.getX(i) || delta.getY(i) || delta.getZ(i))) continue
      const close = delta.name.startsWith('eyeBlink')
      const target = new Float32BufferAttribute(pos.length, 3)
      target.name = delta.name
      let j = 0,
        peak = 0
      for (const {
        base: { a, b, c, u, v, w },
        count,
        close: curl,
      } of bindings) {
        let x = u * delta.getX(a) + v * delta.getX(b) + w * delta.getX(c)
        let y = u * delta.getY(a) + v * delta.getY(b) + w * delta.getY(c)
        let z = u * delta.getZ(a) + v * delta.getZ(b) + w * delta.getZ(c)
        if (close && curl) {
          const amount = smooth(-y, 0.00045, 0.003)
          x += curl.x * amount
          y += curl.y * amount
          z += curl.z * amount
        }
        peak = Math.max(peak, Math.abs(x), Math.abs(y), Math.abs(z))
        for (let k = 0; k < count; k++) target.setXYZ(j++, x, y, z)
      }
      if (peak > 0) geometry.morphAttributes.position.push(target)
    }
    return geometry
  }
  return { strand, rim, finish }
}

// Restrict projection to the two brow regions in HM08's sideways UV island.
// A triangle lookup per knot also conforms the tips to a reshaped forehead.
function browSurface(face: BufferGeometry) {
  const uv = face.attributes.uv
  const indices = face.index!.array
  const u = (i: number) => uv.getX(i) * 2048 - 1510
  const v = (i: number) => (1 - uv.getY(i)) * 2048 - 1058.5
  const patch = []
  for (let j = 0; j < indices.length; j += 3) {
    const a = indices[j],
      b = indices[j + 1],
      c = indices[j + 2]
    const x = u(a),
      y = v(a)
    if (x < 126 || x > 217 || Math.abs(y) > 165) continue
    const bx = u(b) - x,
      by = v(b) - y,
      cx = u(c) - x,
      cy = v(c) - y
    const det = bx * cy - by * cx
    if (Math.abs(det) < 1e-6) continue
    patch.push({
      a,
      b,
      c,
      x,
      y,
      bx,
      by,
      cx,
      cy,
      det,
      minX: Math.min(0, bx, cx),
      maxX: Math.max(0, bx, cx),
      minY: Math.min(0, by, cy),
      maxY: Math.max(0, by, cy),
    })
  }
  const triangles = patch
  return (x: number, y: number): Anchor => {
    for (const p of triangles) {
      const dx = x - p.x,
        dy = y - p.y
      if (dx < p.minX || dx > p.maxX || dy < p.minY || dy > p.maxY) continue
      const v = (dx * p.cy - dy * p.cx) / p.det,
        w = (dy * p.bx - dx * p.by) / p.det
      if (v >= -1e-6 && w >= -1e-6 && v + w <= 1.000001)
        return { a: p.a, b: p.b, c: p.c, u: 1 - v - w, v, w }
    }
    throw Error('Brow point outside the fitted skin.')
  }
}

const styles = {
  soft: { count: 375, start: 25, end: 125, thick: 5.3, lift: 9, arch: 0.53, fall: 5 },
  natural: { count: 515, start: 22, end: 130, thick: 6.8, lift: 8, arch: 0.54, fall: 6 },
  arched: { count: 465, start: 25, end: 128, thick: 5.9, lift: 14, arch: 0.64, fall: 5 },
  full: { count: 625, start: 20, end: 135, thick: 8.6, lift: 6, arch: 0.51, fall: 5 },
}

export function eyebrows(face: BufferGeometry, style: Portrait['brow'], hairColor: string) {
  const { strand, finish } = groom(face)
  const locate = browSurface(face)
  const random = noise(437)
  const tint = new Color(hairColor).lerp(new Color('#60483a'), 0.084)
  const { count, start, end, thick, lift, arch, fall } = styles[style]
  const crest = (t: number, side: number) =>
    177.6 +
    fall * t -
    (lift + 1.4) * exp(-(((t - arch) / (style === 'arched' ? 0.285 : 0.394)) ** 2)) +
    0.59 * side
  const span = (t: number) =>
    thick * (0.52 + 0.48 * smooth(t, 0, 0.12)) * (1 - 0.84 * smooth(t, 0.36, 0.99))
  // Simulate the light blocked by a dense layer of strands. The broad
  // occlusion follows the underlying skin even in viewers without shadows.
  const { uv, color } = face.attributes
  for (let i = 0; i < uv.count; i++) {
    const x = uv.getX(i) * 2048 - 1510,
      y = 1058.5 - (1 - uv.getY(i)) * 2048
    const t = (Math.abs(y) - start) / (end - start)
    if (t < 0 || t > 1.07 || x < 140 || x > 195) continue
    const density = smooth(t, 0, 0.14) * (1 - smooth(t, 0.8, 1.07))
    const d = (x - crest(t, Math.sign(y)) + 1.4) / (span(t) + 1.1)
    const value = 1 - 0.73 * density * exp(-d * d * 0.74)
    color.setXYZ(i, color.getX(i) * value, color.getY(i) * value, color.getZ(i) * value)
  }
  for (const side of [1, -1]) {
    for (let i = 0; i < count; i++) {
      const t = 0.945 * ((0.87 * (i + random())) / count + 0.13 * random())
      const vertical = 1 - smooth(t, 0, 0.28)
      const width = span(t)
      const row = (random() + random() - 1) * width * 1.35
      const dx = (0.067 + 0.106 * random()) * (1 - 0.73 * vertical)
      const dy = -(2 + 4.2 * random()) * vertical - 0.65 * row + (random() - 0.53) * 4.4
      const root = start + (end - start) * t
      const path: Knot[] = []
      const length = 0.00027 + 0.00067 * random()
      for (let j = 0; j <= 4; j++) {
        const q = j / 4
        const x = root + q * dx * (end - start) * (1 - 0.45 * vertical * (1 - q))
        const y = crest(t + q * dx, side) + row + dy * q - 0.7 * sin(q * PI)
        const base = locate(y, -side * x)
        const h = length * (0.29 * q + 0.77 * sin(q * PI))
        const point = sample(face.attributes.position, base).addScaledVector(
          sample(face.attributes.normal, base).normalize(),
          h,
        )
        path.push({ base, point })
      }
      const shade = tint.clone().multiplyScalar(0.57 + random() * 0.83)
      if (random() < 0.11) shade.lerp(new Color('#aa8366'), 0.12)
      strand(path, (0.000052 + random() * 0.000046) * (style === 'full' ? 1.07 : 1), shade)
    }
  }
  return finish()
}

type Midpoint = (i: number, j: number) => number | undefined

export function eyelashes(
  face: BufferGeometry,
  ids: ArrayLike<number>,
  hairColor: string,
  eyeliner: boolean,
  midpoint?: Midpoint,
) {
  const { strand, rim, finish } = groom(face)
  const random = noise(1783)
  const tint = new Color(hairColor).lerp(new Color('#261c17'), eyeliner ? 0.96 : 0.76)
  const slot = new Map<number, number>()
  for (let i = 0; i < ids.length; i++) slot.set(ids[i], i)
  for (const { upper, lower, sign } of lids) {
    for (const margin of [upper, lower]) {
      const top = margin === upper
      const row: number[] = []
      for (const id of margin) {
        const next = slot.get(id)!
        const mid = row.length ? midpoint?.(row[row.length - 1], next) : undefined
        if (mid !== undefined) row.push(mid)
        row.push(next)
      }
      const points = row.map((i) => new Vector3().fromBufferAttribute(face.attributes.position, i))
      const distance = [0]
      for (let i = 1; i < row.length; i++)
        distance.push(distance[i - 1] + points[i].distanceTo(points[i - 1]))
      const total = distance.at(-1)!
      const count = top ? 122 : 61
      for (let j = 0; j < count; j++) {
        const t = 0.041 + (0.924 * (j + random())) / count
        const at = t * total
        const i = distance.findIndex((d) => d > at)
        const f = (at - distance[i - 1]) / (distance[i] - distance[i - 1])
        const base = { a: row[i - 1], b: row[i], c: row[i], u: 1 - f, v: f, w: 0 }
        const root = sample(face.attributes.position, base)
        const span = (0.33 + 0.67 * sin(PI * t) ** 0.69) * (0.74 + 0.44 * random())
        const length = span * (top ? (eyeliner ? 0.0075 : 0.00565) : 0.00335)
        const flare = sign * ((t - 0.39) * 1.36 + 0.26 * (random() - 0.5) + 0.11 * sin(t * 90))
        const curl = (top ? 1 : -1) * (0.65 + 0.35 * random())
        const sweep = (random() - 0.5) * 0.52
        const path: Knot[] = []
        for (let k = 0; k <= 5; k++) {
          const q = k / 5
          const x = length * q * (flare + sweep * (1 - q))
          const y = length * q * (curl * (0.105 + 0.61 * q) + 0.08 * sin(t * 117))
          const z = length * q * (1 - 0.22 * q)
          // Rotate the top fan toward the cheek on closure, retaining lash
          // length and the exact same moving root on the upper rim.
          const close = top
            ? new Vector3(
                0,
                y * (cos(1.04) - 1) - z * sin(1.04),
                z * (cos(1.04) - 1) + y * sin(1.04),
              )
            : undefined
          path.push({ base, point: root.clone().add(new Vector3(x, y, z)), close })
        }
        const shade = tint.clone().multiplyScalar(0.67 + 0.66 * random())
        if (!top) shade.lerp(new Color('#ac8269'), 0.35)
        strand(
          path,
          (0.000063 + 0.000051 * random()) * (top ? (eyeliner ? 1.25 : 0.9) : 0.52),
          shade,
        )
      }
      for (let i = 0; i < row.length; i++) {
        const t = distance[i] / total
        const cover = sin(t * PI)
        if (top) {
          const h = (eyeliner ? 0.00109 : 0.00039) * Math.max(0.084, cover ** 0.62)
          for (const dy of [-0.25, 0.75])
            rim(row[i], new Vector3(0, h * dy, 0.000135), tint, i > 0 && dy < 0)
        } else {
          const h = 0.00023 * cover + 0.00005
          const glow = 0.16 + 0.21 * cover + 0.21 * exp(-(((t - 0.34) / 0.12) ** 2))
          const color = new Color(glow, 0.75 * glow, 0.68 * glow)
          for (const edge of [0, 1])
            rim(
              row[i],
              new Vector3(0, h * (0.2 + edge), 0.00006 + edge * 0.0001),
              color,
              i > 0 && edge === 0,
            )
        }
      }
    }
  }
  return finish()
}
