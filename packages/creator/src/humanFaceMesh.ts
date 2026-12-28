import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, MathUtils } from 'three'
import { project, type View } from './humanMask'
import { type FaceFit } from './humanFaceFit'

const ramp = MathUtils.smoothstep
type Skin = { joints: number[]; weights: number[] }
export type Corner = Skin & {
  x: number
  y: number
  z: number
  u: number
  v: number
  px: number
  nx: number
  ny: number
  nz: number
  locked: boolean
  lower: boolean
}

function skin(a: Skin, b: Skin, t: number): Skin {
  // A split edge can straddle the neck. Preserve skinning through the
  // interpolated edge, selecting the four most significant influences.
  const sums = new Map<number, number>()
  for (const [s, k] of [
    [a, 1 - t],
    [b, t]
  ] as const)
    for (let i = 0; i < 4; i++) sums.set(s.joints[i], (sums.get(s.joints[i]) ?? 0) + k * s.weights[i])
  const ranked = Array.from(sums)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
  while (ranked.length < 4) ranked.push([0, 0])
  const weight = ranked.reduce((s, e) => s + e[1], 0)
  return {
    joints: ranked.map((e) => e[0]),
    weights: ranked.map((e) => e[1] / weight)
  }
}

function bodyPart(geometry: BufferGeometry, triangles: number[]) {
  const geo = new BufferGeometry()
  const remap = new Map<number, number>()
  geo.setIndex(
    triangles.map((i) => {
      if (!remap.has(i)) remap.set(i, remap.size)
      return remap.get(i)!
    })
  )
  for (const [name, a] of Object.entries(geometry.attributes)) {
    const attribute =
      name === 'skinIndex'
        ? new Uint16BufferAttribute(remap.size * a.itemSize, a.itemSize)
        : new Float32BufferAttribute(remap.size * a.itemSize, a.itemSize)
    remap.forEach((out, i) => {
      for (let k = 0; k < a.itemSize; k++) attribute.setComponent(out, k, a.getComponent(i, k))
    })
    geo.setAttribute(name, attribute)
  }
  return geo
}

// Extract a front patch. Lock each position on the boundary, including
// duplicates at atlas seams. Only this patch needs expression buffers.
export function faceMesh(geometry: BufferGeometry, view: View, height: number, fit: FaceFit) {
  const { position, normal, uv, skinIndex, skinWeight } = geometry.attributes
  const { scale, eyes, mouth, lids, lipRadius, lipY } = fit
  const index = geometry.index!.array
  const boundary = new Set<string>()
  const body: number[] = [],
    front: number[] = []
  const active = new Uint8Array(position.count)
  const key = (i: number) => position.getX(i) + ',' + position.getY(i) + ',' + position.getZ(i)
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i) / height,
      z = position.getZ(i) / height
    if (y < 0.837 || z <= 0) continue
    const px = project(view, position.getX(i) / height, z)
    if (Math.abs(px - eyes.x) < 1.48 * scale && y > mouth.y - 0.94 * scale) active[i] = 1
  }
  for (let f = 0; f < index.length; f += 3) {
    const a = index[f],
      b = index[f + 1],
      c = index[f + 2]
    if (active[a] && active[b] && active[c]) front.push(a, b, c)
    else {
      body.push(a, b, c)
      for (const i of [a, b, c]) if (active[i]) boundary.add(key(i))
    }
  }
  if (front.length < 18) return
  const remap = new Map<number, number>()
  const vertices: Corner[] = []
  let triangles = front.map((i) => {
    if (!remap.has(i)) {
      const x = position.getX(i) / height,
        y = position.getY(i) / height,
        z = position.getZ(i) / height
      const px = project(view, x, z)
      remap.set(i, vertices.length)
      vertices.push({
        x,
        y,
        z,
        px,
        u: uv.getX(i),
        v: uv.getY(i),
        nx: normal.getX(i),
        ny: normal.getY(i),
        nz: normal.getZ(i),
        locked: boundary.has(key(i)),
        lower: y < lipY(px),
        weights: [0, 1, 2, 3].map((k) => skinWeight.getComponent(i, k)),
        joints: [0, 1, 2, 3].map((k) => skinIndex.getComponent(i, k))
      })
    }
    return remap.get(i)!
  })
  function insert(a: Corner, b: Corner, t: number) {
    const mix = (x: number, y: number) => (1 - t) * x + t * y
    const x = mix(a.x, b.x),
      y = mix(a.y, b.y),
      z = mix(a.z, b.z),
      px = project(view, x, z)
    const point = {
      x,
      y,
      z,
      px,
      u: mix(a.u, b.u),
      v: mix(a.v, b.v),
      nx: mix(a.nx, b.nx),
      ny: mix(a.ny, b.ny),
      nz: mix(a.nz, b.nz),
      locked: a.locked && b.locked,
      lower: y < lipY(px),
      ...skin(a, b, t)
    }
    return vertices.push(point) - 1
  }
  const edge = (i: number, j: number) => Math.min(i, j) * 1e6 + Math.max(i, j)
  // Red-green refinement retains all neighbouring edge matches. Eyelids
  // and lips need finer samples than the original silhouette grid provides.
  for (let pass = 0; pass < 5 && vertices.length < 7500; pass++) {
    const cuts = new Map<number, number>()
    function cut(i: number, j: number) {
      const a = vertices[i],
        b = vertices[j]
      if (a.locked && b.locked) return -1
      const k = edge(i, j)
      if (cuts.has(k)) return cuts.get(k)!
      const px = (a.px + b.px) / 2,
        y = (a.y + b.y) / 2
      const eye = lids.some((l) => Math.abs(px - l.x) < 0.34 * scale && Math.abs(y - l.y) < 0.23 * scale)
      const lip = Math.abs(px - mouth.x) < 0.61 * scale && Math.abs(y - mouth.y) < 0.28 * scale
      const side = Math.abs(px - eyes.x) > 0.91 * scale || y > eyes.y + 0.64 * scale
      const size = scale * (eye || lip ? 0.036 : side ? 0.175 : 0.088)
      if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 < size * size) return -1
      const m = insert(a, b, 0.5)
      cuts.set(k, m)
      return m
    }
    const refined: number[] = []
    for (let f = 0; f < triangles.length; f += 3) {
      const a = triangles[f],
        b = triangles[f + 1],
        c = triangles[f + 2]
      const ab = cut(a, b),
        bc = cut(b, c),
        ca = cut(c, a)
      if (ab < 0 && bc < 0 && ca < 0) refined.push(a, b, c)
      else if (ab >= 0 && bc >= 0 && ca >= 0) refined.push(a, ab, ca, ab, b, bc, bc, c, ca, ab, bc, ca)
      else {
        function split(i: number, j: number, k: number, ij: number, jk: number) {
          refined.push(i, ij, k)
          if (jk < 0) refined.push(ij, j, k)
          else refined.push(ij, j, jk, ij, jk, k)
        }
        if (ab >= 0 && ca < 0) split(a, b, c, ab, bc)
        else if (bc >= 0 && ab < 0) split(b, c, a, bc, ca)
        else split(c, a, b, ca, ab)
      }
    }
    triangles = refined
    if (!cuts.size) break
  }
  // Split the surface along the measured lip line. The two cut edges
  // share the same bind position, UVs and skin weights, then move apart.
  const line = new Map<number, [number, number]>()
  const seam: number[][] = []
  const sliced: number[] = []
  function section(i: number, j: number) {
    const k = edge(i, j)
    if (line.has(k)) return line.get(k)!
    const a = vertices[i],
      b = vertices[j]
    const l = a.y - lipY(a.px),
      r = b.y - lipY(b.px)
    // The photographed lip line can cross different interpolation
    // segments along this edge. Refine the intersection in camera space.
    let lo = 0,
      hi = 1,
      t = l / (l - r)
    for (let k = 0; k < 12; k++) {
      const x = a.x + (b.x - a.x) * t,
        z = a.z + (b.z - a.z) * t
      const d = a.y + (b.y - a.y) * t - lipY(project(view, x, z))
      if (Math.abs(d) < 1e-8) break
      if (d < 0 === l < 0) lo = t
      else hi = t
      t = (lo + hi) * 0.5
    }
    // Leave an infinitesimal edge at a cut going exactly through a vertex.
    const upper = insert(a, b, MathUtils.clamp(t, 0.0001, 0.9999))
    vertices[upper].lower = false
    const pair: [number, number] = [upper, vertices.push({ ...vertices[upper], lower: true }) - 1]
    line.set(k, pair)
    return pair
  }
  for (let f = 0; f < triangles.length; f += 3) {
    const ids = triangles.slice(f, f + 3)
    const lower = ids.filter((i) => vertices[i].lower)
    if (
      !lower.length ||
      lower.length === 3 ||
      !ids.some((i) => Math.abs(vertices[i].px - mouth.x) < lipRadius * 1.21)
    ) {
      sliced.push(...ids)
      continue
    }
    const k = ids.findIndex((i) => vertices[i].lower === (lower.length === 1))
    const a = ids[k],
      b = ids[(k + 1) % 3],
      c = ids[(k + 2) % 3]
    const ab = section(a, b),
      ac = section(a, c)
    const l = vertices[a].lower ? 1 : 0
    sliced.push(a, ab[l], ac[l], ab[1 - l], b, ac[1 - l], b, c, ac[1 - l])
    if ([ab, ac].some(([i]) => Math.abs(vertices[i].px - mouth.x) < lipRadius))
      seam.push(vertices[ab[0]].px < vertices[ac[0]].px ? [...ab, ...ac] : [...ac, ...ab])
  }
  return {
    vertices,
    triangles: sliced,
    seam,
    remainder: bodyPart(geometry, body)
  }
}

// Preserve the original frontal reprojection when correcting depth.
// Estimate the offset of the model's relative landmarks to this scan.
export function sculpt(vertices: Corner[], fit: FaceFit, view: View) {
  const { scale, eyes, mouth } = fit
  const offsets: number[] = []
  const shape = vertices.map((p) => {
    const w = fit.relief(p.px, p.y)
    if (w !== undefined && !p.locked && Math.abs((p.px - eyes.x) / scale) < 0.92) offsets.push(p.z - w.z)
    return w
  })
  offsets.sort((a, b) => a - b)
  const offset = offsets[offsets.length >> 1] ?? 0
  return vertices.map((p, i) => {
    if (p.locked) return 0
    const fade =
      ramp(p.z, 0.001, 0.017) *
      ramp((p.y - mouth.y) / scale, -0.88, -0.52) *
      (1 - ramp(Math.abs(p.px - eyes.x) / scale, 0.87, 1.38)) *
      (1 - ramp((p.y - eyes.y) / scale, 0.46, 1.06))
    const local = shape[i]
    if (local) {
      const { jaw } = fit
      const jawline = jaw
        ? Math.exp(-(((p.px - jaw.x) / (scale * 0.54)) ** 2 + ((p.y - jaw.y - scale * 0.081) / (scale * 0.206)) ** 2))
        : 0
      const delta = MathUtils.clamp(local.z + offset - p.z + scale * 0.279 * jawline, -scale * 0.25, scale * 0.375)
      // A narrow fold at the lip line separates both ridges. Round the
      // cornea inside the measured eye opening while leaving the corners.
      const lip = (p.y - fit.lipY(p.px)) / scale
      const rim = Math.exp(-(((Math.abs(lip) - 0.056) / 0.046) ** 2))
      const crease = Math.exp(-((lip / 0.026) ** 2))
      let detail =
        scale * (0.017 * rim - 0.014 * crease) * (1 - ramp(Math.abs(p.px - mouth.x) / fit.lipRadius, 0.52, 1))
      for (const lid of fit.lids) {
        const u = (p.px - lid.x) / lid.w
        const v = (p.y - lid.y - eyes.slope * (p.px - lid.x)) / lid.h
        const arc = 1 - u * u
        const lidWeight = 1 - ramp(Math.abs(u), 0.64, 1.1)
        const cornea = Math.exp(-((u * 1.55) ** 2 + (v * 0.97) ** 2))
        const fold = Math.exp(-(((v - arc * 1.48) / 0.39) ** 2))
        detail += scale * lidWeight * (0.023 * cornea - 0.011 * fold)
      }
      p.z += (delta * 0.86 + detail) * fade * local.support
      p.x = p.px * Math.max(0.25, 1 - p.z * view.focal)
    }
    return fade
  })
}
