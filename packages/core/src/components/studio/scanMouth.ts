import {
  BufferGeometry,
  DataTexture,
  Float32BufferAttribute,
  LinearFilter,
  MathUtils,
  MeshStandardMaterial,
  SRGBColorSpace,
  Uint16BufferAttribute,
  Vector3
} from 'three'

type Profile = { center: (x: number) => number; x: number; r: number }
type Projection = (x: number, y: number, z: number) => { x: number; y: number }
type Cut = { a: number; b: number; t: number; upper: number; lower: number; u: number }

// Cut the measured skin on the contact line between the inner lips.
// The two sides occupy exactly the same place at rest. Each receives
// its own row of morph displacements so the photo never stretches over
// a wide-open mouth. A UV split can have separate edges at one position.
export function openMouth(g: BufferGeometry, project: Projection, lips: Profile) {
  const pos = g.attributes.position
  const p = Array.from({ length: pos.count }, (_, i) => {
    const { x, y } = project(pos.getX(i), pos.getY(i), pos.getZ(i))
    const v = y - lips.center(x)
    return { u: (x - lips.x) / lips.r, v: Math.abs(v) < 0.002 ? 0.002 : v }
  })
  const triangles: number[] = []
  const edges = new Map<number, Cut>()
  const links: [Cut, Cut][] = []
  const old = g.index!.array
  function intersection(i: number, j: number) {
    const a = Math.min(i, j),
      b = Math.max(i, j)
    const key = a * pos.count + b
    const existing = edges.get(key)
    if (existing) return existing
    const t = p[a].v / (p[a].v - p[b].v)
    const u = MathUtils.lerp(p[a].u, p[b].u, t)
    const upper = pos.count + 2 * edges.size
    const node = { a, b, t, upper, lower: upper + 1, u }
    edges.set(key, node)
    return node
  }
  for (let i = 0; i < old.length; i += 3) {
    const a = old[i],
      b = old[i + 1],
      c = old[i + 2]
    if (
      (p[a].v > 0 === p[b].v > 0 && p[a].v > 0 === p[c].v > 0) ||
      Math.min(Math.abs(p[a].u), Math.abs(p[b].u), Math.abs(p[c].u)) > 1.09
    ) {
      triangles.push(a, b, c)
      continue
    }
    const ids = [a, b, c]
    const top: number[] = [],
      bottom: number[] = [],
      seam: Cut[] = []
    for (let j = 0; j < 3; j++) {
      const first = ids[j],
        next = ids[(j + 1) % 3]
      const upper = p[first].v > 0
      ;(upper ? top : bottom).push(first)
      if (upper === p[next].v > 0) continue
      const cut = intersection(first, next)
      top.push(cut.upper)
      bottom.push(cut.lower)
      seam.push(cut)
    }
    for (const side of [top, bottom])
      for (let j = 2; j < side.length; j++) triangles.push(side[0], side[j - 1], side[j])
    links.push(seam[0].u < seam[1].u ? [seam[0], seam[1]] : [seam[1], seam[0]])
  }
  if (edges.size) {
    const count = pos.count + 2 * edges.size
    const normal = new Vector3()
    for (const [name, attr] of Object.entries(g.attributes)) {
      const n = attr.itemSize
      const data =
        name === 'skinIndex'
          ? new Uint16BufferAttribute(new Uint16Array(count * n), n)
          : new Float32BufferAttribute(new Float32Array(count * n), n)
      data.array.set(attr.array)
      for (const { a, b, t, upper, lower } of edges.values()) {
        // Skin indices, weights and packed colour coefficients must be
        // copied together. Never interpolate identifiers or packed bytes.
        for (let k = 0; k < n; k++) {
          const value =
            name === 'skinIndex' || name === 'skinWeight' || name === '_splat'
              ? attr.getComponent(t < 0.5 ? a : b, k)
              : MathUtils.lerp(attr.getComponent(a, k), attr.getComponent(b, k), t)
          data.setComponent(upper, k, value)
          data.setComponent(lower, k, value)
        }
        if (name === 'normal') {
          normal.fromBufferAttribute(data, upper).normalize()
          for (const id of [upper, lower]) data.setXYZ(id, normal.x, normal.y, normal.z)
        }
      }
      g.setAttribute(name, data)
    }
    g.setIndex(triangles)
  }
  return {
    side: (i: number) => (i < pos.count ? undefined : (i - pos.count) % 2 === 0),
    interior: (shapes: Float32BufferAttribute[], unit: number) =>
      edges.size ? lining(g, shapes, unit, [...edges.values()], links) : undefined
  }
}

// A scan of closed lips contains no evidence about the teeth or tongue.
// Use a modest, recessed oral lining instead of copying the person's lips
// into that gap. The arches taper to dark corners and stay behind the cut.
function oralTexture() {
  const width = 256,
    height = 128
  const data = new Uint8ClampedArray(width * height * 4)
  const smooth = MathUtils.smoothstep
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const x = Math.abs(((i + 0.5) * 2) / width - 1),
        y = (j + 0.5) / height
      const phase = (x * 2.75 + 0.7 * x * x) % 1
      const edge = Math.min(phase, 1 - phase)
      const gap = 0.23 * smooth(0.07 - edge, 0, 0.07)
      const arch = 0.31 - 0.095 * x * x - 0.038 * Math.exp(-((edge / 0.11) ** 2))
      const teeth = (1 - smooth(y, arch - 0.013, arch + 0.013)) * smooth(y, 0.03, 0.12) * (1 - smooth(x, 0.58, 0.92))
      const tint =
        (1 - 0.82 * x * x) *
        (1 - gap) *
        (0.88 + 0.12 * Math.sin(phase * Math.PI)) *
        (0.66 + 0.28 * smooth(y, 0.08, 0.27))
      const tongue = smooth(y, 0.57 + 0.33 * x * x, 0.86 + 0.11 * x * x) * (1 - smooth(x, 0.38, 0.98))
      const ridge = 1 - 0.23 * Math.exp(-((x / 0.08) ** 2))
      const inner = [32 + 83 * tongue * ridge, 9 + 31 * tongue * ridge, 12 + 37 * tongue * ridge]
      const k = 4 * (j * width + i)
      for (let c = 0; c < 3; c++)
        data[k + c] = MathUtils.lerp(inner[c] * (1 - 0.36 * x), [214, 204, 189][c] * tint, teeth)
      data[k + 3] = 255
    }
  const map = new DataTexture(new Uint8Array(data.buffer), width, height)
  map.colorSpace = SRGBColorSpace
  map.magFilter = map.minFilter = LinearFilter
  map.needsUpdate = true
  return map
}

function lining(g: BufferGeometry, shapes: Float32BufferAttribute[], unit: number, edges: Cut[], links: [Cut, Cut][]) {
  const geometry = new BufferGeometry()
  const rows = [0, 0.11, 0.3, 0.51, 0.69, 0.85, 1]
  const n = edges.length * rows.length
  const position = new Float32BufferAttribute(new Float32Array(n * 3), 3)
  const uv = new Float32BufferAttribute(new Float32Array(n * 2), 2)
  const normal = new Float32BufferAttribute(new Float32Array(n * 3), 3)
  const skinIndex = new Uint16BufferAttribute(new Uint16Array(n * 4), 4)
  const skinWeight = new Float32BufferAttribute(new Float32Array(n * 4), 4)
  const morphs = shapes.map((a) => {
    const m = new Float32BufferAttribute(new Float32Array(n * 3), 3)
    m.name = a.name
    return m
  })
  const { position: source } = g.attributes
  const ids = new Map<Cut, number>()
  for (const [j, edge] of edges.entries()) {
    const { upper, lower, u } = edge
    ids.set(edge, j * rows.length)
    for (const [row, t] of rows.entries()) {
      const id = j * rows.length + row
      const depth = unit * 6.8 * Math.sin(t * Math.PI)
      position.setXYZ(id, source.getX(upper), source.getY(upper), source.getZ(upper) - depth)
      uv.setXY(id, MathUtils.clamp(0.5 + 0.5 * u, 0, 1), t)
      normal.setXYZ(id, 0, 0, 1)
      for (let k = 0; k < 4; k++) {
        skinIndex.setComponent(id, k, g.attributes.skinIndex.getComponent(upper, k))
        skinWeight.setComponent(id, k, g.attributes.skinWeight.getComponent(upper, k))
      }
      for (const [index, attr] of shapes.entries()) {
        // Don't scale the entire dental arch with the jaw. For narrow
        // speech openings more of the visible gap is filled by teeth.
        // Map monotonically and retain exact attachment at both lips.
        const gap = Math.hypot(attr.getX(upper) - attr.getX(lower), attr.getY(upper) - attr.getY(lower))
        const ratio = MathUtils.clamp((12 * unit) / Math.max(unit, gap), 1, 4.6)
        const rowWeight = t === 1 ? 1 : (ratio * t) / (1 + (ratio - 1) * t)
        const mix = (k: number) => MathUtils.lerp(attr.getComponent(upper, k), attr.getComponent(lower, k), rowWeight)
        const tongue = attr.name === 'tongueOut' ? 1 : attr.name === 'viseme_TH' ? 0.53 : 0
        const extension =
          unit * 19 * tongue * Math.exp(-((u / 0.52) ** 2) - ((t - 0.81) / 0.2) ** 2) * Math.sin(t * Math.PI)
        morphs[index].setXYZ(id, mix(0), mix(1) + extension * (0.85 - t), mix(2) + extension)
      }
    }
  }
  const faces: number[] = []
  for (const [a, b] of links) {
    for (let row = 0; row < rows.length - 1; row++) {
      const i = ids.get(a)! + row,
        j = ids.get(b)! + row
      faces.push(i, i + 1, j, j, i + 1, j + 1)
    }
  }
  geometry.setIndex(faces)
  geometry.setAttribute('position', position)
  geometry.setAttribute('normal', normal)
  geometry.setAttribute('uv', uv)
  geometry.setAttribute('skinIndex', skinIndex)
  geometry.setAttribute('skinWeight', skinWeight)
  geometry.morphTargetsRelative = true
  geometry.morphAttributes.position = morphs
  const material = new MeshStandardMaterial({ map: oralTexture(), roughness: 0.58 })
  return { geometry, material }
}
