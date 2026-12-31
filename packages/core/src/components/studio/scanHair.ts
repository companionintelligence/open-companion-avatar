import { CatmullRomCurve3, Vector3 } from 'three'
import type { Camera, Frame } from './scanSurface'
import type { paint } from './scanTexture'
import { strandMesh, type Sample } from './scanHairMesh'
export { attachGroom, type HairGroom } from './scanHairMesh'

export function probability(frame: Frame, x: number, y: number) {
  const crop = frame.hair
  if (!crop) return 0
  const u = x - crop.x,
    v = y - crop.y
  return u >= 0 && v >= 0 && u < crop.width && v < crop.width ? crop.confidence[v * crop.width + u] : 0
}

// Limit extensions to a narrow band around the original head. A confident
// patch disconnected from the subject must never enter the visual hull.
export function restoreHair(frame: Frame) {
  const { hair, width, height, mask } = frame
  if (!hair) return
  const before = mask.slice()
  const radius = Math.max(2, Math.round(height * 0.009))
  for (let y = Math.max(radius, hair.y); y < Math.min(height - radius, hair.y + hair.width); y++)
    for (let x = Math.max(radius, hair.x); x < Math.min(width - radius, hair.x + hair.width); x++) {
      const i = y * width + x
      if (before[i] || probability(frame, x, y) < 212) continue
      for (const d of [-radius, radius, -radius * width, radius * width]) {
        if (before[i + d] && before[i + 2 * d]) {
          mask[i] = 1
          break
        }
      }
    }
}

// The weaker eigenvector of a local image gradient tensor follows
// coherent strands. Ignore flat skin, clipped edges and nearly isotropic
// patches. Its sign is ambiguous, so orient it with the comb direction.
export function fiberDirection(frame: Pick<Frame, 'width' | 'height' | 'pixels'>, u: number, v: number) {
  const { width, height, pixels } = frame
  const gray = (k: number) => (pixels[4 * k] + 2 * pixels[4 * k + 1] + pixels[4 * k + 2]) / 4
  function tensor(step: number) {
    const margin = 4 * step
    if (u < margin || u >= width - margin || v < margin || v >= height - margin) return
    let xx = 0,
      xy = 0,
      yy = 0
    for (let y = v - 3 * step; y <= v + 3 * step; y += step)
      for (let x = u - 3 * step; x <= u + 3 * step; x += step) {
        const i = y * width + x
        const gx = gray(i + step) - gray(i - step),
          gy = gray(i + width * step) - gray(i - width * step)
        xx += gx * gx
        xy += gx * gy
        yy += gy * gy
      }
    // Dark fine fibres can be visible with only a few levels of contrast.
    // Require a particularly coherent direction in that range.
    if (xx + yy < 150) return
    const anisotropy = Math.hypot(xx - yy, 2 * xy) / (xx + yy)
    if (anisotropy < (xx + yy < 600 ? 0.58 : 0.27)) return
    const angle = 0.5 * Math.atan2(2 * xy, xx - yy)
    return { x: -Math.sin(angle), y: Math.cos(angle), anisotropy }
  }
  // Preserve fine strands when resolved. Broader locks still supply a
  // useful direction when the native patch has little local contrast.
  const fine = tensor(1)
  if (fine) return fine
  const coarse = tensor(2)
  if (coarse) return { ...coarse, anisotropy: coarse.anisotropy * 0.78 }
}

// Back-project a local orientation through the camera's perspective
// derivative onto the measured tangent plane. Unlike treating an image
// vector as a world vector, this works on oblique and stacked views.
function tangentAt(c: Camera, u: number, v: number, f: number, n: Vector3, du: number, dv: number) {
  const right = new Vector3(c.cos, 0, -c.sin)
  const ray = new Vector3(c.sin, 0, c.cos)
  const gx = right.addScaledVector(ray, (u - c.cx) / (c.scale * c.distance))
  const gy = new Vector3(0, -1, 0)
  if (!c.verticalScale) gy.addScaledVector(ray, (v - c.cy) / (c.scale * c.distance))
  else gy.y *= c.verticalScale / f
  const tangent = gx.multiplyScalar(dv).addScaledVector(gy, -du).cross(n)
  if (tangent.lengthSq() < 1e-7) return
  return tangent.normalize()
}

function support(cameras: Camera[], point: Vector3, n: Vector3) {
  const { x, y, z } = point
  const crown = y > 1.7 && n.y > 0.53
  const reference = new Vector3(0.045 * Math.sin(x * 54), -1, -0.26).projectOnPlane(n).normalize()
  const lateral = n.clone().cross(reference)
  let parallel = 0,
    diagonal = 0,
    evidence = 0
  const observations: { c: Camera; rgb: number[]; weight: number }[] = []
  let opposed = 0,
    baseline = false
  for (const c of cameras) {
    if (!c.hair) continue
    const facing =
      n.x * (c.sin - x / c.distance) +
      n.z * (c.cos - z / c.distance) +
      (c.verticalScale ? 0 : (n.y * (0.89 - y)) / c.distance)
    if (facing < (crown ? -0.55 : 0.17)) continue
    const f = c.scale / (1 - (x * c.sin + z * c.cos) / c.distance)
    const u = Math.round(c.cx + f * (x * c.cos - z * c.sin))
    // At the crown all the lenses may lie below the actual surface.
    // Require agreement on the inside of the silhouette from two sides.
    const v = Math.round(c.cy + (0.89 - y) * (c.verticalScale ?? f) + (crown ? 0.007 * c.scale : 0))
    if (u < 0 || v < 0 || u >= c.width || v >= c.height || !c.mask[v * c.width + u]) continue
    const score = probability(c, u, v)
    if (score < 66) opposed++
    if (score < (y < 1.46 ? 201 : 175)) continue
    if (observations.some((o) => o.c.cos * c.cos + o.c.sin * c.sin < 0.974)) baseline = true
    const portrait = c.details?.[0] ?? c.portrait
    let pixels = c.pixels,
      width = c.width,
      height = c.height,
      px = u,
      py = v
    if (portrait && !portrait.closeup) {
      const a = Math.round((u - portrait.left) * portrait.scale),
        b = Math.round((v - portrait.top) * portrait.scale)
      if (
        a > 4 &&
        b > 4 &&
        a < portrait.size - 4 &&
        b < portrait.size - 4 &&
        portrait.pixels[4 * (a + b * portrait.size) + 3]
      ) {
        px = a
        py = b
        pixels = portrait.pixels
        width = height = portrait.size
      }
    }
    const index = 4 * (py * width + px)
    const rgb = [pixels[index], pixels[index + 1], pixels[index + 2]]
    const inset = Math.max(1, Math.round(0.004 * f))
    const interior =
      probability(c, u - inset, v) > 156 &&
      probability(c, u + inset, v) > 156 &&
      probability(c, u, v - inset) > 156 &&
      probability(c, u, v + inset) > 156
    const weight = (0.18 + Math.max(0, facing) ** 2) * (score / 255) ** 2 * (interior ? 1 : 0.36)
    observations.push({ c, rgb, weight })
    // At the hairline the strongest gradient often follows the edge of
    // the mask itself. It gives no evidence for the direction of growth.
    if (!interior || facing < 0.42 || score < 201) continue
    const strand = fiberDirection({ width, height, pixels }, px, py)
    if (!strand) continue
    const tangent = tangentAt(c, u, v, f, n, strand.x, strand.y)
    if (!tangent) continue
    // Only a line, not its sign, is observable in the photo. Accumulate
    // a 2x2 orientation tensor in the local tangent frame so the two
    // sides of a swept-back lock agree even for near-horizontal fibres.
    const a = tangent.dot(reference),
      b = tangent.dot(lateral)
    const w = weight * strand.anisotropy ** 2
    parallel += w * (a * a - b * b)
    diagonal += 2 * w * a * b
    evidence += w
  }
  if (!baseline || observations.length <= opposed || reference.lengthSq() < 0.001) return
  const coherence = Math.hypot(parallel, diagonal) / (evidence + 0.12)
  const angle = 0.5 * Math.atan2(diagonal, parallel) * Math.min(1, coherence * 1.17)
  const flow = reference.multiplyScalar(Math.cos(angle)).addScaledVector(lateral, Math.sin(angle))
  // Estimate the root colour independently of the texture tile chosen
  // for the body. An edge texel in a single view must not tint a strand.
  const center = [0, 1, 2].map((k) => {
    const channel = observations.map((o) => o.rgb[k]).sort((a, b) => a - b)
    return 0.5 * (channel[(channel.length - 1) >> 1] + channel[channel.length >> 1])
  })
  const rgb = [0, 0, 0]
  // A specular glint can be several times brighter than a dark root,
  // even though its absolute RGB difference is small.
  const tolerance = 7 + 0.14 * Math.max(...center)
  let sum = 0
  for (const obs of observations) {
    const difference = Math.max(...obs.rgb.map((v, i) => Math.abs(v - center[i])))
    const w = obs.weight / (1 + (difference / tolerance) ** 2)
    for (let k = 0; k < 3; k++) rgb[k] += obs.rgb[k] * w
    sum += w
  }
  return { point, normal: n, flow: flow.normalize(), rgb: rgb.map((v) => v / sum), margin: 1 }
}

type GuidePoint = NonNullable<ReturnType<typeof support>>
type TexturedSurface = ReturnType<typeof paint>

// The strand budget only covers the outermost layer. Add fine, aligned
// variation underneath, using a transverse coordinate in bind space for
// each observed guide. Adjacent triangles share the same guide phases
// even when they belong to different camera charts.
function fibreTexture(
  guide: GuidePoint,
  a: Vector3,
  b: Vector3,
  c: Vector3,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  det: number
) {
  const cross = guide.flow.clone().cross(guide.normal)
  const origin = a.dot(cross),
    ds = b.dot(cross) - origin,
    dt = c.dot(cross) - origin
  const footprint = Math.hypot(ds * cy - dt * by, dt * bx - ds * cx) / Math.abs(det)
  if (footprint > 0.004) return () => 0
  const p = guide.point
  const phase = Math.floor(p.x * 8507 + p.y * 16091 + p.z * 47609)
  const band = (step: number, seed: number) => {
    const strength = Math.min(1, Math.max(0, 1.55 - footprint / step))
    if (!strength) return () => 0
    const noise = (k: number) => {
      const bits = Math.imul(k ^ seed, 0x45d9f3b)
      return Math.imul(bits ^ (bits >>> 16), 0x45d9f3b) / 2147483648
    }
    return (d: number) => {
      const u = d / step
      const i = Math.floor(u),
        t = u - i
      const value = noise(i)
      return strength * (value + (noise(i + 1) - value) * t * t * (3 - 2 * t))
    }
  }
  const fine = band(0.00068, phase)
  const group = band(0.00185, phase + 1249)
  return (s: number, t: number) => {
    const d = origin + ds * s + dt * t
    return fine(d) * 0.145 + group(d) * 0.095
  }
}

// Near the crown the body atlas is often seen only at grazing incidence.
// Repair clipped texels underneath the strands from the same multi-view
// colour samples. Only touch triangles confirmed as hair, including the
// subpixel UV footprints of nearly edge-on crown facets.
function balanceHair(mesh: TexturedSurface, samples: (GuidePoint | undefined)[], connected: Set<GuidePoint>) {
  const { pixels, uv, size, indices } = mesh
  const u = (i: number) => uv[2 * i] * size,
    v = (i: number) => uv[2 * i + 1] * size
  const cap = new Map<number, number[]>()
  // An edge-on facet can span less than one texel, so the centre of
  // every sampled neighbour may be outside that triangle. Accumulate
  // the measured colour in a small footprint before blending it once.
  for (const [i, s] of samples.entries()) {
    if (!s || s.normal.y < 0.65 || s.point.y < 1.69 || !connected.has(s)) continue
    deposit(u(i), v(i), s.rgb, s.normal.y ** 2)
  }
  function deposit(x: number, y: number, rgb: number[], confidence: number) {
    for (let j = Math.max(0, Math.floor(y) - 2); j < Math.min(size, Math.floor(y) + 3); j++)
      for (let k = Math.max(0, Math.floor(x) - 2); k < Math.min(size, Math.floor(x) + 3); k++) {
        const idx = 4 * (j * size + k)
        const current = cap.get(idx) ?? [0, 0, 0, 0]
        const weight = confidence / (1 + (j + 0.5 - y) ** 2 + (k + 0.5 - x) ** 2)
        for (let d = 0; d < 3; d++) current[d] += rgb[d] * weight
        current[3] += weight
        cap.set(idx, current)
      }
  }
  const va = new Vector3(),
    vb = new Vector3(),
    vc = new Vector3()
  for (let j = 0; j < indices.length; j += 3) {
    const a = indices[j],
      b = indices[j + 1],
      c = indices[j + 2]
    const p = samples[a],
      q = samples[b],
      r = samples[c]
    if (!p || !q || !r || !connected.has(p) || !connected.has(q) || !connected.has(r)) continue
    const x = u(a),
      y = v(a),
      bx = u(b) - x,
      by = v(b) - y,
      cx = u(c) - x,
      cy = v(c) - y
    const det = bx * cy - cx * by
    // Cover thin triangular slivers spanning several texels at the apex.
    // Shared directed edges are visited only once.
    if (Math.min(p.normal.y, q.normal.y, r.normal.y) > 0.72 && Math.min(p.point.y, q.point.y, r.point.y) > 1.7) {
      for (const [m, n] of [
        [a, b],
        [b, c],
        [c, a]
      ]) {
        if (m > n) continue
        const steps = Math.ceil(Math.hypot(u(n) - u(m), v(n) - v(m)) / 2.5)
        for (let step = 1; step < steps; step++) {
          const t = step / steps
          deposit(
            u(m) * (1 - t) + u(n) * t,
            v(m) * (1 - t) + v(n) * t,
            samples[m]!.rgb.map((c, i) => c * (1 - t) + t * samples[n]!.rgb[i]),
            0.82
          )
        }
      }
    }
    if (Math.abs(det) < 1e-5) continue
    va.fromArray(mesh.positions, a * 3)
    vb.fromArray(mesh.positions, b * 3)
    vc.fromArray(mesh.positions, c * 3)
    const [fp, fq, fr] = [p, q, r].map((g) => fibreTexture(g, va, vb, vc, bx, by, cx, cy, det))
    const top = Math.max(0, Math.floor(Math.min(y, v(b), v(c))))
    const left = Math.max(0, Math.floor(Math.min(x, u(b), u(c))))
    const right = Math.min(size, Math.ceil(Math.max(x, u(b), u(c))))
    const bottom = Math.min(size, Math.ceil(Math.max(y, v(b), v(c))))
    const crown = Math.max(0, Math.min(1, (p.normal.y + q.normal.y + r.normal.y) / 1.5 - 0.84))
    for (let row = top; row < bottom; row++)
      for (let col = left; col < right; col++) {
        const dx = col + 0.5 - x,
          dy = row + 0.5 - y
        const s = (dx * cy - dy * cx) / det,
          t = (dy * bx - dx * by) / det
        if (s < 0 || t < 0 || s + t > 1) continue
        const index = 4 * (row * size + col)
        const color = (k: number) => p.rgb[k] * (1 - s - t) + q.rgb[k] * s + r.rgb[k] * t
        let distance = 0
        for (let k = 0; k < 3; k++) distance = Math.max(distance, Math.abs(color(k) - pixels[index + k]))
        // Follow the observed diffuse colour at the root while retaining
        // photographic highlights and fine contrast inside each tile.
        const amount = Math.min(0.91, Math.max(0.67 * crown, Math.min(0.72, distance / 16), (distance - 42) / 48))
        const variation = (fp(s, t) * (1 - s - t) + fq(s, t) * s + fr(s, t) * t) / Math.hypot(1 - s - t, s, t)
        for (let k = 0; k < 3; k++) {
          const value = pixels[index + k] + amount * (color(k) - pixels[index + k])
          pixels[index + k] = value + Math.min(68, value) * variation
        }
      }
  }
  for (const [index, values] of cap) {
    const amount = Math.min(0.94, values[3] * 1.3)
    for (let k = 0; k < 3; k++) pixels[index + k] += amount * (values[k] / values[3] - pixels[index + k])
  }
}

// Trace the observed tangent field with a spatial index. Local sheet
// normals prevent a strand from jumping across an ear or wrapping from
// the back of a long lock through to its front.
function field(mesh: TexturedSurface, cameras: Camera[]) {
  const cells = new Map<number, GuidePoint[]>()
  const key = (x: number, y: number, z: number) => x + 256 * y + 65536 * z
  const cell = (x: number) => Math.floor(x / 0.018)
  const seen = new Map<number, GuidePoint | undefined>()
  const surface: (GuidePoint | undefined)[] = []
  const roots: GuidePoint[] = []
  const p = new Vector3(),
    n = new Vector3()
  for (let i = 0; i < mesh.positions.length; i += 3) {
    p.fromArray(mesh.positions, i)
    if (p.y < 1.02 || Math.abs(p.x) > 0.31) continue
    n.fromArray(mesh.normals, i).normalize()
    if (n.y < -0.66 || n.lengthSq() < 0.99) continue
    const k = key(Math.round(p.x * 232), Math.round(p.y * 232), Math.round(p.z * 232))
    if (seen.has(k)) {
      surface[i / 3] = seen.get(k)
      continue
    }
    const guide = support(cameras, p.clone(), n.clone())
    seen.set(k, guide)
    if (!guide) continue
    surface[i / 3] = guide
    const bin = key(cell(p.x), cell(p.y), cell(p.z))
    if (!cells.has(bin)) cells.set(bin, [])
    cells.get(bin)!.push(guide)
    roots.push(guide)
  }
  function neighbors(p: Vector3, fn: (guide: GuidePoint, d: number) => void) {
    const u = cell(p.x),
      v = cell(p.y),
      w = cell(p.z)
    for (let z = w - 1; z <= w + 1; z++)
      for (let y = v - 1; y <= v + 1; y++)
        for (let x = u - 1; x <= u + 1; x++) {
          const list = cells.get(key(x, y, z))
          if (!list) continue
          for (const item of list) {
            const d = item.point.distanceToSquared(p)
            if (d < 0.018 ** 2) fn(item, d)
          }
        }
  }
  // For long styles follow only patches connected to observed scalp hair.
  // A dark garment elsewhere in two photos cannot start an isolated tuft.
  const connected = new Set(roots.filter((s) => s.point.y > 1.565 && Math.abs(s.point.x) < 0.195))
  for (const item of connected) neighbors(item.point, (q) => connected.add(q))
  let low = 1.55
  for (const s of connected) low = Math.min(low, s.point.y)
  const long = low < 1.41
  // On a short cut look for supported growth below each root along
  // the local sheet. Near the nape, temples or forehead a horizontal
  // highlight must not become a long strand tracing the skin boundary.
  if (!long) {
    const down = new Vector3(),
      delta = new Vector3(),
      side = new Vector3()
    for (const root of connected) {
      if (root.normal.y > 0.68) continue
      down.set(0, -1, 0).projectOnPlane(root.normal).normalize()
      side.crossVectors(down, root.normal)
      let reach = 0,
        left = 0,
        right = 0
      neighbors(root.point, (s) => {
        if (!connected.has(s) || root.normal.dot(s.normal) < 0.56) return
        delta.subVectors(s.point, root.point)
        const advance = delta.dot(down)
        const across = delta.dot(side)
        left = Math.max(left, -across - 0.6 * Math.abs(advance))
        right = Math.max(right, across - 0.6 * Math.abs(advance))
        if (advance <= 0) return
        reach = Math.max(reach, advance - 0.6 * delta.addScaledVector(down, -advance).length())
      })
      root.margin = Math.min(1, reach / 0.013, 0.2 + Math.min(left, right) / 0.009)
      const taper = Math.max(1 - root.margin, Math.min(0.55, (1.615 - root.point.y) * 14))
      root.flow.lerp(down, taper * 0.9).normalize()
    }
  }
  if (connected.size > 40) balanceHair(mesh, surface, connected)
  function trace(root: GuidePoint, random: () => number) {
    const path: GuidePoint[] = [root]
    const target = long ? 8 + Math.floor(18 * random()) : 4 + Math.floor(7 * random())
    const stride = long ? 0.014 : 0.008
    for (let j = 0; j < target; j++) {
      const a = path.at(-1)!
      if (a.margin < 0.3) break
      const point = a.point.clone().addScaledVector(a.flow, stride)
      const normal = new Vector3(),
        flow = new Vector3(),
        rgb = [0, 0, 0]
      let total = 0,
        margin = 0,
        correction = 0,
        forward = false
      neighbors(point, (s, d) => {
        if (!connected.has(s) || s.normal.dot(a.normal) < 0.28) return
        const delta = s.point.clone().sub(point)
        if (d < (long ? 0.015 : 0.009) ** 2 && delta.dot(a.flow) > -0.42 * stride) forward = true
        const weight = (1 - d / 0.018 ** 2) ** 3
        margin += weight * s.margin
        correction += weight * delta.dot(s.normal)
        normal.addScaledVector(s.normal, weight)
        flow.addScaledVector(s.flow, (a.flow.dot(s.flow) < 0 ? -1 : 1) * weight)
        for (let k = 0; k < 3; k++) rgb[k] += s.rgb[k] * weight
        total += weight
      })
      if (!forward || total < 0.01) break
      normal.normalize()
      point.addScaledVector(normal, correction / total)
      flow.normalize().lerp(a.flow, 0.36).projectOnPlane(normal).normalize()
      if (flow.lengthSq() < 0.9 || flow.dot(a.flow) < 0.35) break
      path.push({ point, normal, flow, rgb: rgb.map((v) => v / total), margin: margin / total })
    }
    return path
  }
  return { roots: Array.from(connected), trace, long }
}

// Closed, tapered individual strands, grouped around shared guides. The
// silhouette is preserved by planting roots slightly inside the surface.
// Seeded choices keep repeated exports of the same capture deterministic.
export function strandGroom(mesh: TexturedSurface, cameras: Camera[]) {
  if (cameras.filter((c) => c.hair).length < 2) return
  const { roots, trace, long } = field(mesh, cameras)
  if (!roots.length) return
  let seed = 846173
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  // Distribute a bounded budget across the whole scan, not just the first
  // side in input or surface-net order.
  for (let i = roots.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[roots[i], roots[j]] = [roots[j], roots[i]]
  }
  const meshBuilder = strandMesh()
  for (const root of roots) {
    const line = trace(root, random)
    if (line.length < 2) {
      // A short hairline tuft at the edge of support. Do not extrapolate
      // the direction across the forehead or onto adjacent clothing.
      line.push({ ...root, point: root.point.clone().addScaledVector(root.flow, 0.0016 + 0.002 * random()) })
    }
    const curve = new CatmullRomCurve3(line.map((s) => s.point))
    const length = curve.getLength()
    const wave = long ? 0.001 + Math.min(0.003, length * 0.025) : 0.00068
    const phase = random() * Math.PI * 2
    const family = 2 + Math.floor(random() * 3)
    for (let i = 0; i < family; i++) {
      const path: Sample[] = []
      const stop = 0.67 + 0.33 * random()
      // Reserve extra segments for curved locks. Straighter, shorter
      // guides leave room for distinct roots in the same vertex budget.
      const spacing = long || line[0].flow.dot(line.at(-1)!.flow) < 0.85 ? 0.018 : 0.025
      const segments = Math.min(16, 4 + Math.floor((length * stop) / spacing))
      const offset = ((i + random()) / family - 0.5) * (long ? 0.0041 : 0.0036)
      const lift = long ? 0.0012 + random() * 0.0027 : 0.00064 + random() * 0.00106
      const twist = phase + random() * 0.42
      for (let j = 0; j <= segments; j++) {
        const t = j / segments
        const u = t * stop
        const k = Math.floor(u * (line.length - 1))
        const a = line[k],
          b = line[k + 1]
        const f = u * (line.length - 1) - k
        const point = curve.getPoint(u)
        const normal = a.normal.clone().lerp(b.normal, f).normalize()
        const flow = a.flow.clone().lerp(b.flow, f).normalize()
        const across = flow.cross(normal)
        const curl = Math.sin(twist + length * u * 94)
        const taper = (0.53 + 0.47 * (a.margin + (b.margin - a.margin) * f)) * (1 - 0.28 * Math.max(0, normal.y) ** 3)
        point.addScaledVector(across, offset + curl * wave * t)
        point.addScaledVector(
          normal,
          -0.00045 +
            taper * (lift * Math.sin(Math.PI * t * 0.92) + ((long ? 0.0015 : 0.00072) + curl * wave * 0.48) * t)
        )
        path.push({ point, normal, rgb: a.rgb.map((v, c) => v + (b.rgb[c] - v) * f) })
      }
      const radius = (0.000125 + 0.000135 * random()) * (0.52 + 0.48 * root.margin)
      if (!meshBuilder.add(path, radius, 0.84 + 0.32 * random())) return meshBuilder.finish()
    }
  }
  return meshBuilder.finish()
}

// Add short, tapered tufts following the local tangent. A tuft shares a
// root and its photographed texel with the head. The strand paths are
// estimated, not observable individually at full-body frame resolution.
export function groom(mesh: ReturnType<typeof paint>, cameras: Camera[]) {
  if (cameras.filter((c) => c.hair).length < 2) return 0
  const xyz: number[] = [],
    norm: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  const base = mesh.positions.length / 3
  const seen = new Set<string>()
  let count = 0
  for (let i = 0; i < base; i++) {
    if (mesh.positions[3 * i + 1] < 1.48) continue
    const p = new Vector3().fromArray(mesh.positions, 3 * i)
    if (Math.abs(p.x) > 0.215) continue
    const n = new Vector3().fromArray(mesh.normals, 3 * i).normalize()
    if (n.y < -0.56) continue
    const flow = support(cameras, p, n)?.flow
    if (!flow) continue
    const key = p
      .toArray()
      .map((v) => Math.round(v * 188))
      .join(':')
    if (seen.has(key)) continue
    seen.add(key)
    const noise = Math.sin(p.x * 1834 + p.y * 1329 + p.z * 983)
    flow.x += 0.105 * noise
    flow.projectOnPlane(n)
    if (flow.lengthSq() < 0.003) continue
    flow.normalize()
    const across = new Vector3().crossVectors(flow, n)
    const len = 0.008 + 0.003 * noise
    const mid = p
      .clone()
      .addScaledVector(flow, len * 0.48)
      .addScaledVector(n, 0.0021)
    const start = base + xyz.length / 3
    const vertex = (point: Vector3, normal: Vector3) => {
      xyz.push(point.x, point.y, point.z)
      norm.push(normal.x, normal.y, normal.z)
      uv.push(mesh.uv[i * 2], mesh.uv[i * 2 + 1])
    }
    for (let j = 0; j < 3; j++) {
      const a = (Math.PI * 2 * j) / 3
      const radial = n.clone().multiplyScalar(Math.cos(a)).addScaledVector(across, Math.sin(a))
      vertex(mid.clone().addScaledVector(radial, 0.00082), radial.lerp(n, 0.68).normalize())
      const cur = start + j,
        next = start + ((j + 1) % 3)
      indices.push(i, next, cur, start + 3, cur, next)
    }
    vertex(
      p
        .clone()
        .addScaledVector(flow, len)
        .addScaledVector(n, 0.001 + 0.0006 * noise),
      n
    )
    count++
  }
  if (count) {
    const append = (a: Float32Array, b: number[]) => {
      const out = new Float32Array(a.length + b.length)
      out.set(a)
      out.set(b, a.length)
      return out
    }
    mesh.positions = append(mesh.positions, xyz)
    mesh.normals = append(mesh.normals, norm)
    mesh.uv = append(mesh.uv, uv)
    const joined = new Uint32Array(mesh.indices.length + indices.length)
    joined.set(mesh.indices)
    joined.set(indices, mesh.indices.length)
    mesh.indices = joined
  }
  return count
}
