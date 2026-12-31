import { facialFeatures } from './scanFeatures'
import type { Camera, Surface } from './scanSurface'
export type DepthPoint = { x: number; y: number; z: number }

// Triangulate the nose itself before fitting the relative landmarks.
// A coarse hull can recess the tip when even one profile has a weak mask.
// Compare both sides independently so a single oblique view or a head
// turn cannot drag the whole face along the optical axis.
export function fitApex(cameras: Camera[], hull: number) {
  const front = cameras[0],
    tip = front.face?.[1]
  if (!tip || front.moving) return hull
  const u = (tip.x - front.cx) / front.scale
  const sides: number[][] = [[], []]
  for (const c of cameras.slice(1)) {
    const sample = c.face?.[1]
    if (!sample || Math.abs(c.sin) < 0.28 || c.cos < 0.32) continue
    const t = (sample.x - c.cx) / c.scale
    const a = c.cos + (t * c.sin) / c.distance
    const b = -c.sin + (t * c.cos) / c.distance
    const depth = (t - a * u) / (b - (a * u) / front.distance)
    if (!Number.isFinite(depth) || Math.abs(depth - hull) > 0.021) continue
    const x = u * (1 - depth / front.distance)
    const y = (tip.y - front.cy) / (front.verticalScale ?? front.scale / (1 - depth / front.distance))
    const f = c.verticalScale ?? c.scale / (1 - (x * c.sin + depth * c.cos) / c.distance)
    if (Math.abs(c.cy + y * f - sample.y) > 0.018 * c.scale) continue
    sides[Number(c.sin > 0)].push(depth)
  }
  if (sides.some((s) => !s.length)) return hull
  const [left, right] = sides.map((s) => {
    s.sort((a, b) => a - b)
    const m = (s.length - 1) / 2
    return (s[Math.floor(m)] + s[Math.ceil(m)]) / 2
  })
  const disagreement = Math.abs(left - right)
  const trust = Math.max(0, 1 - (disagreement / 0.015) ** 2)
  return hull + Math.max(-0.014, Math.min(0.014, (left + right) / 2 - hull)) * trust
}

// Intersect each landmark ray from the frontal photo with its oblique
// observations. Work relative to the nose so small camera pans cancel.
export function faceDepth(cameras: Camera[], apex: number) {
  const front = cameras[0],
    points = front.face!
  const relative = (1 - apex / front.distance) / front.scale
  const depth = points.map((p) => apex + (points[1].z - p.z) * relative)
  const anchors = cameras.slice(1).flatMap((c) => {
    if (!c.face || c.face.length < 468 || Math.abs(c.sin) < 0.21 || c.cos < 0.32) return []
    const noseX = (points[1].x - front.cx) * relative
    const noseY = (points[1].y - front.cy) / (front.verticalScale ?? 1 / relative)
    const f = c.scale / (1 - (noseX * c.sin + apex * c.cos) / c.distance)
    const dx = (c.face[1].x - c.cx - (noseX * c.cos - apex * c.sin) * f) / c.scale
    const dy = c.face[1].y - c.cy - noseY * (c.verticalScale ?? f)
    if (Math.abs(dx) > 0.07 || Math.abs(dy) > 0.075 * c.scale) return []
    return [{ c, dx, dy }]
  })
  for (let j = 0; j < Math.min(468, points.length); j++) {
    const p = points[j],
      u = (p.x - front.cx) / front.scale
    let weight = 0.43,
      sum = 0
    for (const { c, dx, dy } of anchors) {
      const other = c.face![j]
      const t = (other.x - c.cx) / c.scale - dx
      const a = c.cos + (t * c.sin) / c.distance,
        b = -c.sin + (t * c.cos) / c.distance
      const baseline = b - (a * u) / front.distance
      if (Math.abs(baseline) < 0.18) continue
      const z = (t - a * u) / baseline
      const correction = z - depth[j]
      if (Math.abs(correction) > 0.034) continue
      const x = u * (1 - z / front.distance)
      const y = (p.y - front.cy) / (front.verticalScale ?? front.scale / (1 - z / front.distance))
      const sy = c.verticalScale ?? c.scale / (1 - (x * c.sin + z * c.cos) / c.distance)
      const vertical = (other.y - c.cy - dy) / sy - y
      if (Math.abs(vertical) > 0.026) continue
      const w = Math.abs(baseline) / (1 + (vertical / 0.012) ** 2 + (correction / 0.019) ** 2)
      sum += w * correction
      weight += w
    }
    depth[j] += sum / weight
  }
  return { depth, views: 1 + anchors.length }
}

// Refine the measured surface only around the head. Cache shared midpoints
// and split both sides of every cut edge, including the transition ring.
export function subdivideHead(mesh: Surface, selected?: (x: number, y: number, z: number) => boolean) {
  const points = Array.from(mesh.positions),
    idx = mesh.indices
  const edges = new Map<number, number>(),
    n = mesh.positions.length / 3
  const key = (a: number, b: number) => Math.min(a, b) * n + Math.max(a, b)
  const high = Uint8Array.from({ length: n }, (_, i) =>
    Number(
      selected
        ? selected(points[3 * i], points[3 * i + 1], points[3 * i + 2])
        : points[3 * i + 1] > 1.495 && Math.abs(points[3 * i]) < 0.21
    )
  )
  for (let i = 0; i < idx.length; i++) {
    const a = idx[i],
      b = idx[i % 3 === 2 ? i - 2 : i + 1]
    if (!high[a] || !high[b] || edges.has(key(a, b))) continue
    edges.set(key(a, b), points.length / 3)
    for (let j = 0; j < 3; j++) points.push(0.5 * (points[3 * a + j] + points[3 * b + j]))
  }
  const out: number[] = []
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i],
      b = idx[i + 1],
      c = idx[i + 2]
    const ab = edges.get(key(a, b)),
      bc = edges.get(key(b, c)),
      ca = edges.get(key(c, a))
    // Edges are selected by both endpoints, so there are 0, 1 or 3.
    if (ab && bc && ca) out.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca)
    else if (ab) out.push(a, ab, c, ab, b, c)
    else if (bc) out.push(b, bc, a, bc, c, a)
    else if (ca) out.push(c, ca, b, ca, a, b)
    else out.push(a, b, c)
  }
  mesh.positions = new Float32Array(points)
  mesh.indices = new Uint32Array(out)
}

// Fit a local tangent plane. A weighted mean alone flattens the
// neighbourhood of each landmark, leaving scallops on sloping cheeks.
// Regularize the slope for isolated landmarks and nearly collinear sets.
export function sampleFace(points: DepthPoint[], depths: number[], x: number, y: number, factor: number) {
  let weight = 0,
    sx = 0,
    sy = 0,
    sz = 0,
    xx = 0,
    xy = 0,
    yy = 0,
    xz = 0,
    yz = 0,
    sr = 0,
    xr = 0,
    yr = 0,
    zr = 0,
    rr = 0,
    ww = 0
  for (let j = 0; j < Math.min(468, points.length); j++) {
    const dx = (points[j].x - x) * factor,
      dy = (points[j].y - y) * factor
    const r = dx * dx + dy * dy
    if (r > 0.0009) continue
    const w = Math.exp(-r / 0.000084)
    const z = depths[j]
    sx += w * dx
    sy += w * dy
    sz += w * z
    weight += w
    xx += w * dx * dx
    yy += w * dy * dy
    xy += w * dx * dy
    xz += w * dx * z
    yz += w * dy * z
    sr += w * r
    xr += w * dx * r
    yr += w * dy * r
    zr += w * z * r
    rr += w * r * r
    ww += w * w
  }
  if (weight < 0.001) return
  const reg = weight * 0.000002
  const a = xx - (sx * sx) / weight + reg,
    b = xy - (sx * sy) / weight,
    c = yy - (sy * sy) / weight + reg
  const u = xz - (sx * sz) / weight,
    v = yz - (sy * sz) / weight
  const det = a * c - b * b
  const intercept = (sz - ((c * u - b * v) * sx + (a * v - b * u) * sy) / det) / weight
  // A plane rounds off the nose and fills the eye sockets. Add a radial
  // curvature term only where samples span a neighbourhood. Regress the
  // squared radius against the same plane first, keeping slope independent.
  const rx = xr - (sr * sx) / weight,
    ry = yr - (sr * sy) / weight
  const scaleX = (c * rx - b * ry) / det,
    scaleY = (a * ry - b * rx) / det
  const centre = (sr - scaleX * sx - scaleY * sy) / weight
  const covariance = zr - (sr * sz) / weight - scaleX * u - scaleY * v
  const variance = Math.max(0, rr - (sr * sr) / weight - scaleX * rx - scaleY * ry)
  const support = Math.max(0, Math.min(1, ((weight * weight) / ww - 4) / 5))
  const bend = (centre * covariance) / (variance + weight * 1.25e-9)
  const depth = intercept - Math.max(-0.0024, Math.min(0.0024, bend)) * support
  return { depth, confidence: weight / (weight + 0.115) }
}

// Fit the face model's *observed* relative depth samples to the front of
// the visual hull. Keep the silhouette, back of head and hair untouched.
export function refineFace(surface: Surface, cameras: Camera[]) {
  let { positions } = surface
  const camera = cameras[0],
    points = camera.face
  if (!points || points.length < 468) return 0
  const { cx, cy, scale, distance } = camera
  const width = Math.abs(points[454].x - points[234].x) / scale
  if (width < 0.08 || width > 0.27) return 0
  const tip = points[1]
  let apex = -1
  for (let i = 0; i < positions.length; i += 3) {
    const f = scale / (1 - positions[i + 2] / distance)
    const x = cx + positions[i] * f,
      y = cy + (0.89 - positions[i + 1]) * (camera.verticalScale ?? f)
    if (Math.hypot(x - tip.x, y - tip.y) < 0.028 * scale) apex = Math.max(apex, positions[i + 2])
  }
  if (apex < -0.2) return 0
  apex = fitApex(cameras, apex)
  const measured = faceDepth(cameras, apex)
  const factor = (1 - apex / distance) / scale
  // Split twice only near the eyes and lips. The angular fit fixes the
  // overall shape, with finer gradients for eyelids and the lip boundary.
  const features = facialFeatures(points, factor)
  const areas = [
    [33, 133, 0.011],
    [362, 263, 0.011],
    [61, 291, 0.016],
    [98, 327, 0.015]
  ].map(([a, b, r]) => {
    return {
      u: (points[a].x + points[b].x) / 2,
      v: (points[a].y + points[b].y) / 2,
      radius: Math.min(0.045, (Math.hypot(points[a].x - points[b].x, points[a].y - points[b].y) * factor) / 2 + 0.009),
      r
    }
  })
  for (let pass = 0; pass < 2; pass++) {
    subdivideHead(surface, (x, y, z) => {
      if (z < apex - 0.063 || y < 1.45) return false
      const f = scale / (1 - z / distance)
      const u = cx + x * f,
        v = cy + (0.89 - y) * (camera.verticalScale ?? f)
      const margin = pass ? 0.004 : 0.012
      return areas.some(
        (a) => Math.abs(a.u - u) * factor < a.radius + margin && Math.abs(a.v - v) * factor < a.r + margin
      )
    })
  }
  positions = surface.positions
  let changed = 0
  for (let i = 0; i < positions.length; i += 3) {
    const z = positions[i + 2]
    if (z < apex - 0.083 || positions[i + 1] < 1.45) continue
    const f = scale / (1 - z / distance),
      x = cx + positions[i] * f,
      y = cy + (0.89 - positions[i + 1]) * (camera.verticalScale ?? f)
    const sample = sampleFace(points, measured.depth, x, y, factor)
    if (!sample) continue
    const relief = features(x, y)
    const delta = Math.min(0.025, Math.max(-0.025, 0.001 + sample.depth + relief - z))
    const blend = Math.min(1, (z - apex + 0.083) / 0.038) * sample.confidence
    const next = z + delta * blend
    const k = (distance - next) / (distance - z)
    positions[i] *= k
    if (!camera.verticalScale) positions[i + 1] = 0.89 + (positions[i + 1] - 0.89) * k
    positions[i + 2] = next
    changed++
  }
  return changed > 50 ? measured.views : 0
}
