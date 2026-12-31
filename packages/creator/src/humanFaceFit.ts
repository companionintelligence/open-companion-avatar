import { MathUtils } from 'three'
import type { Joint2, View } from './humanMask'

const clamp = MathUtils.clamp

// Work in frontal image space (body height = 1). The landmarks are
// normalized to the original frame, including the margin above the head.
export function faceFit(view: View) {
  const { width, height } = view.pixels
  function project(p: Joint2) {
    return {
      x: (p.x * width - view.center) / view.scale,
      y: 1 - (p.y * height - view.top) / view.span,
      z: (-(p.z ?? 0) * width) / view.scale
    }
  }
  const points = view.face?.map(project)
  const pose = view.points?.map(project)
  const plausible = (p?: Joint2) => !!p && Math.abs(p.x) < 0.14 && p.y > 0.815 && p.y < 0.995
  function pair(set: typeof points, r: number, l: number) {
    if (!set || !plausible(set[r]) || !plausible(set[l])) return
    const a = set[r],
      b = set[l]
    const w = b.x - a.x
    if (w < 0.017 || w > 0.068 || Math.abs(a.y - b.y) > w * 0.52) return
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      w,
      slope: (b.y - a.y) / w
    }
  }
  const irises = pair(points, 468, 473) ?? pair(points, 159, 386)
  const lips = pair(points, 61, 291)
  const found = !!(
    irises &&
    lips &&
    Math.abs(lips.x - irises.x) < irises.w * 0.6 &&
    irises.y - lips.y > 0.38 * irises.w &&
    irises.y - lips.y < 1.8 * irises.w
  )
  // A cutout may have neither a portrait detector nor pose points. Estimate
  // the centre from the head outline so an off-centre stance still works.
  function silhouette() {
    let left = width,
      right = 0
    const row = Math.round(view.top + view.span * 0.066) * width
    for (let i = 0; i < width; i++)
      if (view.alpha[row + i]) {
        left = Math.min(left, i)
        right = Math.max(right, i)
      }
    return {
      x: ((left + right) / 2 - view.center) / view.scale,
      y: 0.933,
      w: clamp(((right - left) * 0.418) / view.scale, 0.027, 0.05),
      slope: 0
    }
  }
  const eyes = found ? irises! : (pair(pose, 5, 2) ?? silhouette())
  const scale = eyes.w
  const mouth = found
    ? lips!
    : (pair(pose, 10, 9) ?? {
        ...eyes,
        w: 0.81 * scale,
        y: eyes.y - scale * 0.99
      })
  if (found && points && plausible(points[13]) && plausible(points[14])) {
    mouth.y = (points[13].y + points[14].y) / 2
  }
  const lipRadius = clamp(mouth.w / 2, 0.23 * scale, 0.64 * scale)
  function baseline(x: number) {
    const t = clamp((x - mouth.x) / lipRadius, -1, 1)
    if (found && points) {
      const corner = points[t < 0 ? 61 : 291]
      if (Math.abs(corner.y - mouth.y) < scale * 0.28) return mouth.y + t * t * (corner.y - mouth.y)
    }
    return mouth.y + t * lipRadius * mouth.slope
  }
  // Trace the actual contact line between upper and lower lips. Measure
  // deviations from the corner curve independently on both sides so one
  // missing landmark cannot drag the opposite half of the mouth with it.
  const contour = [-1, 0, 1].map((t) => ({ x: mouth.x + t * lipRadius, dy: 0 }))
  if (found && points) {
    for (const [upper, lower] of [
      [80, 88],
      [81, 178],
      [82, 87],
      [312, 317],
      [311, 402],
      [310, 318]
    ]) {
      const a = points[upper],
        b = points[lower]
      if (!plausible(a) || !plausible(b) || Math.abs(a.x - b.x) > scale * 0.085 || Math.abs(a.y - b.y) > scale * 0.18)
        continue
      const x = (a.x + b.x) * 0.5
      const dx = (x - mouth.x) / lipRadius
      const dy = (a.y + b.y) * 0.5 - baseline(x)
      if (Math.abs(dy) > scale * 0.085 || Math.abs(dx) > 0.94 || (upper < 100 ? dx > 0 : dx < 0)) continue
      if (contour.every((sample) => Math.abs(sample.x - x) > lipRadius * 0.06)) contour.push({ x, dy })
    }
    contour.sort((a, b) => a.x - b.x)
  }
  function lipY(x: number) {
    const i = contour.findIndex((sample) => sample.x >= x)
    if (i < 1) return baseline(x)
    const a = contour[i - 1],
      b = contour[i]
    return baseline(x) + a.dy + ((b.dy - a.dy) * (x - a.x)) / (b.x - a.x)
  }
  const lids = ([-1, 1] as const).map((sign) => {
    const p = points?.[sign < 0 ? 159 : 386],
      q = points?.[sign < 0 ? 145 : 374]
    const iris = points?.[sign < 0 ? 468 : 473]
    const outer = points?.[sign < 0 ? 33 : 263],
      inner = points?.[sign < 0 ? 133 : 362]
    const brow = points?.[sign < 0 ? 105 : 334]
    const cx = eyes.x + sign * scale * 0.5
    // The lid centre stays between the canthi when the subject looks away.
    const x =
      found && inner && outer && plausible(inner) && plausible(outer)
        ? clamp((inner.x + outer.x) * 0.5, cx - scale * 0.07, cx + scale * 0.07)
        : cx
    let y = eyes.y + eyes.slope * (x - eyes.x)
    let h = 0.088 * scale,
      w = 0.225 * scale
    if (found && p && q && plausible(p) && plausible(q)) {
      y = (p.y + q.y) * 0.5
      h = clamp((p.y - q.y) * 0.5, scale * 0.054, scale * 0.126)
    }
    if (found && outer && inner && plausible(outer) && plausible(inner))
      w = clamp(Math.abs(outer.x - inner.x) * 0.5, 0.16 * scale, 0.29 * scale)
    return {
      x,
      y,
      h,
      w,
      sign,
      side: sign < 0 ? 'Right' : 'Left',
      irisX: found && iris && plausible(iris) ? iris.x : x,
      irisY: found && iris && plausible(iris) ? iris.y : y,
      browY: found && brow && plausible(brow) ? brow.y : y + scale * 0.27
    }
  })
  const samples =
    found && points ? points.filter((p) => plausible(p) && Number.isFinite(p.z) && Math.abs(p.z) < scale * 1.6) : []
  const depth = samples.some((p) => Math.abs(p.z) > scale * 0.025)
  // Smooth the landmark depth field instead of importing the face detector's
  // template. The measured hull remains the authority at the perimeter.
  function relief(x: number, y: number) {
    if (!depth) return
    let z = 0,
      sum = 0,
      fineZ = 0,
      fineSum = 0,
      nearest = 1
    const spread = 0.011 + 0.018 * MathUtils.smoothstep(Math.abs(x - eyes.x) / scale, 0.44, 1.04)
    for (const p of samples) {
      const d = ((x - p.x) ** 2 + (y - p.y) ** 2) / (scale * scale)
      if (d > 0.2) continue
      nearest = Math.min(d, nearest)
      const w = Math.exp(-d / spread)
      z += w * p.z
      sum += w
      fineZ += w * w * w * p.z
      fineSum += w * w * w
    }
    const support = 1 - MathUtils.smoothstep(nearest, 0.023, 0.115)
    if (sum > 0 && support > 0) {
      // Keep the sharper relief only near measured samples. A broad kernel
      // alone rounds off the nose and fills in the groove between the lips.
      const base = z / sum
      const detail = clamp(fineZ / fineSum - base, -scale * 0.066, scale * 0.066)
      const confidence = 1 - MathUtils.smoothstep(nearest, 0.0015, 0.014)
      return { z: base + 0.76 * detail * confidence, support }
    }
  }
  const chin = points?.[152]
  const jaw = found && chin && plausible(chin) && mouth.y - chin.y > scale * 0.3 ? chin : undefined
  return { eyes, scale, mouth, lids, lipY, lipRadius, found, relief, jaw }
}
export type FaceFit = ReturnType<typeof faceFit>
