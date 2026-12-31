import { Matrix3, Vector3 } from 'three'
import { anchors, displacedAnchors } from './faceShape'
import { fitProportions } from './fitProportions'
import { neutralPoints } from './realBody'
import type { Recipe } from './types'

export interface Observation {
  landmarks: readonly { x: number; y: number }[]
  width: number
  height: number
  // MediaPipe visibility is optional. A masked sample never enters the solve,
  // view score, or the residual alignment for appearance.
  weights?: readonly number[]
  expression?: number
}
const oval = new Set([
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148,
  176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
])
const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length * 0.5)]
const unit = (x: number) => Math.max(0, Math.min(1, x))
const zero = () => new Matrix3().multiplyScalar(0)
function outer(m: Matrix3, u: Vector3, w: number) {
  const a = m.elements
  for (let j = 0; j < 3; j++)
    for (let k = 0; k < 3; k++) a[3 * j + k] += u.getComponent(j) * u.getComponent(k) * w
}
function observations(o: Observation) {
  const data = Array.from({ length: 468 }, (_, i) => {
    const p = o.landmarks[i],
      q = o.weights?.[i] ?? 1
    const weight =
      p && Number.isFinite(p.x + p.y + q) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
        ? unit(q)
        : 0
    return { u: weight ? p.x * o.width : 0, v: weight ? -p.y * o.height : 0, weight }
  })
  if (data.filter((p) => p.weight > 0).length < 320 || !(o.width > 0 && o.height > 0))
    throw Error('Incomplete face landmarks.')
  return data
}
type Row = ReturnType<typeof observations>[number]
type Camera = {
  right: Vector3
  up: Vector3
  direction: Vector3
  scale: number
  cx: number
  cy: number
  origin: Vector3
}
function projection(cam: Camera, p: Vector3) {
  const local = p.clone().sub(cam.origin)
  const s = cam.scale / Math.max(0.6, 1 - 0.78 * local.dot(cam.direction))
  return { x: cam.cx + s * local.dot(cam.right), y: -(cam.cy + s * local.dot(cam.up)) }
}
// Estimate a scaled orthographic camera, orthogonalize its image axes, then
// resolve translation, scale and the weak perspective correction together.
// We recompute robust weights in image space, including for the view score.
function camera(ref: Vector3[], data: Row[], expression: number) {
  const origin = ref[168].clone()
  const basis = ref.map((p) => p.clone().sub(origin))
  const weights = data.map((v, i) => {
    const p = basis[i]
    const expressive = (p.y < -0.041 && Math.abs(p.x) < 0.046) || Math.abs(p.y) < 0.018
    return v.weight * (oval.has(i) ? 0.52 : 1) * (expressive ? 1 - 0.87 * expression : 1)
  })
  const w = weights.slice()
  let cam: Camera | undefined
  for (let step = 0; step < 6; step++) {
    let u = 0,
      v = 0,
      m = 0
    const mean = new Vector3()
    const x = basis.map((p, i) => {
      const a = cam ? p.clone().divideScalar(Math.max(0.6, 1 - 0.78 * p.dot(cam.direction))) : p
      mean.addScaledVector(a, w[i])
      u += data[i].u * w[i]
      v += data[i].v * w[i]
      m += w[i]
      return a
    })
    u /= m
    v /= m
    mean.divideScalar(m)
    const mtx = zero(),
      r = new Vector3(),
      t = new Vector3()
    x.forEach((p, i) => {
      const d = p.clone().sub(mean)
      outer(mtx, d, w[i])
      r.addScaledVector(d, (data[i].u - u) * w[i])
      t.addScaledVector(d, (data[i].v - v) * w[i])
    })
    mtx.invert()
    r.applyMatrix3(mtx).normalize()
    t.applyMatrix3(mtx).normalize()
    const z = new Vector3().crossVectors(r, t).normalize()
    const ortho = new Vector3().crossVectors(t, z)
    r.add(ortho).normalize()
    t.crossVectors(z, r).normalize()
    let numerator = 0,
      denominator = 0
    x.forEach((p, i) => {
      const d = p.clone().sub(mean)
      const a = d.dot(r),
        b = d.dot(t)
      numerator += w[i] * (a * (data[i].u - u) + b * (data[i].v - v))
      denominator += w[i] * (a * a + b * b)
    })
    const scale = numerator / denominator
    if (!Number.isFinite(scale) || scale <= 0 || z.lengthSq() < 0.9)
      throw Error('Degenerate camera fit.')
    const next: Camera = {
      right: r,
      up: t,
      direction: z,
      scale,
      cx: u - scale * mean.dot(r),
      cy: v - scale * mean.dot(t),
      origin,
    }
    ref.forEach((p, i) => {
      const q = projection(next, p)
      const error = Math.hypot(q.x - data[i].u, q.y + data[i].v) / scale
      const visibility = unit(1 + Math.min(0, basis[i].x * z.x) * 24)
      w[i] = (weights[i] * Math.max(0.1, visibility)) / Math.sqrt(1 + (error / 0.0045) ** 2)
    })
    cam = next
  }
  const errors = ref.map((p, i) => {
    const q = projection(cam!, p)
    return Math.hypot(q.x - data[i].u, q.y + data[i].v) / cam!.scale
  })
  const error = middle(errors.filter((_, i) => w[i] > 0.1))
  return {
    cam: cam!,
    weights: w,
    error,
    angle: (Math.atan2(cam!.direction.x, cam!.direction.z) * 180) / Math.PI,
  }
}

function residualWarp(cam: Camera, ref: Vector3[], data: Row[], weights: number[]) {
  const controls = ref.map((p, i) => {
    const q = projection(cam, p)
    const du = data[i].u - q.x,
      dv = -data[i].v - q.y
    const f = Math.min(0.97, (cam.scale * 0.009) / (Math.hypot(du, dv) + 1e-6))
    return { ...q, du: du * f, dv: dv * f, w: weights[i] }
  })
  // Bin the local correction to avoid a full landmark search for each of
  // the tens of thousands of skin vertices. Displacements fade at the hairline.
  const stride = 0.007 * cam.scale
  const grid = new Map<number, typeof controls>()
  for (const c of controls) {
    if (c.w < 0.04) continue
    const x = Math.floor(c.x / stride),
      y = Math.floor(c.y / stride)
    for (let i = x - 3; i <= x + 3; i++)
      for (let j = y - 3; j <= y + 3; j++) {
        const key = i * 10000 + j
        if (!grid.has(key)) grid.set(key, [])
        grid.get(key)!.push(c)
      }
  }
  const p = new Vector3()
  return (x: number, y: number, z: number) => {
    const q = projection(cam, p.set(x, y, z))
    const list = grid.get(Math.floor(q.x / stride) * 10000 + Math.floor(q.y / stride))
    if (!list) return q
    let sum = 0.003,
      u = 0,
      v = 0
    for (const a of list) {
      const d = ((q.x - a.x) ** 2 + (q.y - a.y) ** 2) / stride ** 2
      const w = a.w * Math.exp(-d * 1.32)
      u += a.du * w
      v += a.dv * w
      sum += w
    }
    return { x: q.x + u / sum, y: q.y + v / sum }
  }
}

export type FitReport = {
  index: number
  angle: number
  before: number
  after: number
  reason: string
}
// A recipe allows the solver to fit anatomical morphs. A raw mesh supports
// the displacement pass alone (calibration and synthetic geometry tests).
export function fitFace(source: Recipe | Float32Array, photos: Observation[]) {
  const recipe = source instanceof Float32Array ? undefined : source
  let points = source instanceof Float32Array ? source : neutralPoints(source)
  if (!photos.length || photos.length > 6)
    throw Error('Choose one to six portraits of the same person.')
  const base = anchors(points)
  const reports: FitReport[] = photos.map((_, index) => ({
    index,
    angle: 0,
    before: 0,
    after: 0,
    reason: '',
  }))
  const candidates = photos.flatMap((o, index) => {
    const report = reports[index]
    try {
      const data = observations(o)
      const expression = unit(o.expression ?? 0)
      const first = camera(base, data, expression)
      const { angle, cam, error } = first
      Object.assign(report, { angle, before: error, after: error })
      if (!Number.isFinite(error) || error > 0.009) report.reason = 'inconsistent landmarks'
      else if (Math.abs(angle) > 72 || Math.abs(cam.direction.y) > 0.57)
        report.reason = 'angle too steep'
      else if (cam.scale * 0.13 < 78) report.reason = 'face too small'
      else if (expression > 0.94) report.reason = 'strong expression'
      else return [{ index, data, expression, first, report }]
    } catch {
      report.reason = 'incomplete landmarks'
    }
    return []
  })
  if (!candidates.length)
    throw Error('No usable face. Try a clear, neutral portrait in even light.')
  // There is no privileged first image. Rank all cameras, merge duplicates
  // and exclude individual outliers before computing the shared shape.
  candidates.sort(
    (a, b) =>
      a.first.error - b.first.error ||
      b.first.cam.scale - a.first.cam.scale ||
      a.first.angle - b.first.angle,
  )
  const typical = middle(candidates.map((a) => a.first.error))
  const included: typeof candidates = []
  for (const a of candidates) {
    if (a.first.error > Math.min(0.009, typical * 1.95 + 0.001))
      a.report.reason = 'inconsistent landmarks'
    else if (included.some((b) => a.first.cam.direction.distanceTo(b.first.cam.direction) < 0.085))
      a.report.reason = 'similar angle'
    else included.push(a)
  }
  if (!included.some((v) => Math.abs(v.first.angle) < 28))
    throw Error('Include one clear front view with relaxed eyes and a closed mouth.')
  const proportions =
    recipe &&
    fitProportions(recipe, (trial) => {
      const model = anchors(trial)
      const residual = new Float64Array(model.length * included.length * 2)
      let j = 0
      for (const { data, expression, first } of included) {
        const { cam } = camera(model, data, expression)
        for (const [i, vertex] of model.entries()) {
          const view = projection(cam, vertex)
          // Freeze the starting weights so a trial cannot improve its score by
          // downweighting a difficult point. Normalize for resolution and views.
          const s = Math.sqrt(first.weights[i] / included.length) / first.cam.scale
          residual[j++] = s * (view.x - data[i].u)
          residual[j++] = s * (view.y + data[i].v)
        }
      }
      return residual
    })
  if (recipe && proportions) points = neutralPoints(recipe, proportions)
  const offsets = new Array<number>(1404).fill(0)
  let ref = proportions ? anchors(points) : base
  for (let step = 0; step < 6; step++) {
    const fits = included.map((v) => ({
      ...v,
      fit: step || proportions ? camera(ref, v.data, v.expression) : v.first,
    }))
    for (let i = 0; i < base.length; i++) {
      const mtx = new Matrix3().multiplyScalar(0.11 * fits.length)
      const rhs = new Vector3()
      for (const {
        data,
        fit: { cam, weights },
      } of fits) {
        const p = projection(cam, ref[i])
        const du = (data[i].u - p.x) / cam.scale,
          dv = (data[i].v + p.y) / cam.scale
        const w = weights[i]
        // Use the same weak perspective model as the camera. Include depth
        // derivatives on the cheeks and jaw instead of treating every depth
        // plane as if it projected at the scale of the bridge of the nose.
        const s = 1 / (1 - 0.78 * ref[i].clone().sub(cam.origin).dot(cam.direction))
        const right = cam.right
          .clone()
          .addScaledVector(cam.direction, (0.78 * (p.x - cam.cx)) / cam.scale)
          .multiplyScalar(s)
        const up = cam.up
          .clone()
          .addScaledVector(cam.direction, (0.78 * (-p.y - cam.cy)) / cam.scale)
          .multiplyScalar(s)
        outer(mtx, right, w)
        outer(mtx, up, w)
        rhs.addScaledVector(right, w * du).addScaledVector(up, w * dv)
      }
      const change = rhs.applyMatrix3(mtx.invert())
      for (let k = 0; k < 3; k++) {
        const j = i * 3 + k
        const limit = k === 2 ? 1000 : 1120
        offsets[j] = Math.round(
          Math.max(-limit, Math.min(limit, offsets[j] * 0.915 + change.getComponent(k) * 73000)),
        )
      }
    }
    ref = displacedAnchors(points, offsets)
  }
  const projections = included.map((v) => {
    const fitted = camera(ref, v.data, v.expression)
    const cam = fitted.cam
    v.report.angle = fitted.angle
    v.report.after = fitted.error
    return {
      index: v.index,
      direction: cam.direction,
      project: residualWarp(cam, ref, v.data, fitted.weights),
    }
  })
  return { offsets, projections, reports, proportions }
}

// Use a single rigid registration for colour checks. In particular, never
// apply the training-time residual warp to the held-out photograph.
export function holdoutCamera(points: Float32Array, obs: Observation) {
  const { cam } = camera(anchors(points), observations(obs), unit(obs.expression ?? 0))
  const v = new Vector3()
  return {
    direction: cam.direction,
    project: (_id: number, x: number, y: number, z: number) => projection(cam, v.set(x, y, z)),
  }
}

// Register a withheld view to the fitted geometry without changing identity.
// Error is normalized by the projected width of a nominal 130 mm face.
export function reprojection(points: Float32Array, obs: Observation) {
  const data = observations(obs),
    ref = anchors(points)
  const { cam, error, angle } = camera(ref, data, unit(obs.expression ?? 0))
  // Also report the same complete set in both runs. Reweighting during
  // camera fitting must never drop a hard point from this second score.
  const residuals = ref
    .flatMap((point, i) => {
      if (data[i].weight <= 0) return []
      const q = projection(cam, point)
      return [(100 * Math.hypot(q.x - data[i].u, q.y + data[i].v)) / (cam.scale * 0.13)]
    })
    .sort((a, b) => a - b)
  return {
    percent: (error * 100) / 0.13,
    angle,
    points: residuals.length,
    allMedian: residuals[Math.floor(residuals.length / 2)],
    allP95: residuals[Math.ceil(0.95 * residuals.length) - 1],
  }
}
