import { Float32BufferAttribute, MathUtils, type BufferGeometry } from 'three'
import { ARKIT_52, OCULUS_VISEMES } from '../../services/face/facialTiers'
import { perimeters, mouth } from './scanFeatures'
import type { Camera } from './scanSurface'
import type { DepthPoint } from './scanFace'
import { openMouth } from './scanMouth'

// Only camera intrinsics and measured points cross back to the main
// thread. No frame, landmark array or fitted camera is saved in the GLB.
export type ExpressionFrame = Pick<Camera, 'cx' | 'cy' | 'scale' | 'verticalScale' | 'distance'> & {
  ground: number
  face: DepthPoint[]
}
type Point = { x: number; y: number }
const names = [...ARKIT_52, ...OCULUS_VISEMES.slice(1)]
type Shape = (typeof names)[number]
const { smoothstep, lerp, clamp } = MathUtils
const fall = (d: number, r: number) => Math.exp(-((d / r) ** 2))
const mixPoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

// Interpolate the two sides of an observed aperture independently.
// With the face de-rolled, every horizontal coordinate has a local
// contact line. Narrow eyes and an asymmetric smile keep their shape.
function aperture(points: Point[], ids: number[]) {
  const path = ids.map((i) => points[i])
  const half = ids.length / 2
  const inner = path[0].x,
    outer = path[half].x
  function curve(p: Point[]) {
    p.sort((a, b) => a.x - b.x)
    return (x: number) => {
      if (x <= p[0].x) return p[0].y
      for (let i = 1; i < p.length; i++) {
        const a = p[i - 1],
          b = p[i]
        if (x <= b.x) return lerp(a.y, b.y, (x - a.x) / Math.max(1e-5, b.x - a.x))
      }
      return p.at(-1)!.y
    }
  }
  const top = curve(path.slice(0, half + 1))
  const bottom = curve([path[0], ...path.slice(half)])
  return {
    x: (outer + inner) * 0.5,
    r: (outer - inner) * 0.5,
    top,
    bottom,
    center: (u: number) => (top(u) + bottom(u)) * 0.5
  }
}

// Work in a local frame where 64 units span the eyes. Project every
// vertex through the same calibrated camera as the photographic atlas.
// This includes stacked captures with independent vertical calibration.
export function expressionFit(g: BufferGeometry, frame?: ExpressionFrame) {
  if (!frame || frame.face.length < 468 || frame.face.some((p) => !Number.isFinite(p.x + p.y))) return
  const { face, cx, cy, scale, distance, ground, verticalScale } = frame
  const right = mixPoint(face[33], face[133]),
    left = mixPoint(face[362], face[263])
  const width = Math.hypot(left.x - right.x, left.y - right.y)
  if (!(width > 8 && width / scale > 0.033 && width / scale < 0.125 && left.x - right.x > width * 0.78)) return
  const center = mixPoint(left, right),
    c = (left.x - right.x) / width,
    s = (left.y - right.y) / width
  const mm = width / 64
  function local(u: number, v: number) {
    const dx = (u - center.x) / mm,
      dy = (v - center.y) / mm
    return { x: c * dx + s * dy, y: s * dx - c * dy }
  }
  const points = face.map((p) => local(p.x, p.y))
  const lips = aperture(points, mouth)
  const eyes = perimeters.slice(0, 2).map((ids) => aperture(points, ids))
  const floor = points[152].y
  const seam = lips.center(lips.x)
  if (
    !eyes.every((e) => e.r >= 7 && e.r <= 25) ||
    lips.r < 9 ||
    lips.r > 42 ||
    Math.abs(lips.x) > 19 ||
    seam > -33 ||
    seam < -105 ||
    floor > seam - 14 ||
    floor < -155
  )
    return
  const pos = g.attributes.position
  function project(x: number, y: number, z: number) {
    const focal = scale / (1 - z / distance)
    return local(cx + x * focal, cy + (0.89 - y - ground) * (verticalScale ?? focal))
  }
  let apex = -Infinity
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) < 1.42 - ground) continue
    const z = pos.getZ(i)
    const p = project(pos.getX(i), pos.getY(i), z)
    if (Math.hypot(p.x - points[1].x, p.y - points[1].y) < 18) apex = Math.max(apex, z)
  }
  if (!Number.isFinite(apex)) return
  const unit = (mm * (1 - apex / distance)) / scale
  const contains = (i: number) => {
    const z = pos.getZ(i),
      y = pos.getY(i)
    if (y < 1.4 - ground || z < apex - 84 * unit) return false
    const p = project(pos.getX(i), y, z)
    return p.y > floor - 37 && p.y < 43 && Math.abs(p.x) < 73
  }
  // Require actual surface coverage across both eyes, nose and lips.
  // Leave incomplete faces static rather than exporting unusable controls.
  const covered = new Uint32Array(4)
  let count = 0
  for (let i = 0; i < pos.count; i++)
    if (contains(i)) {
      count++
      const p = project(pos.getX(i), pos.getY(i), pos.getZ(i))
      if (Math.abs(p.y) < 8 && Math.abs(Math.abs(p.x) - 32) < 10) covered[Number(p.x > 0)]++
      if (Math.abs(p.y - seam) < 8 && Math.abs(p.x - lips.x) < 18) covered[2]++
      if (Math.hypot(p.x - points[1].x, p.y - points[1].y) < 10) covered[3]++
    }
  if (covered.some((n) => n < 6) || count > 36000) return
  return { contains, project, apex, unit, points, lips, eyes, seam, floor, c, s, mm, frame }
}
type Fit = NonNullable<ReturnType<typeof expressionFit>>

// Each phoneme mixes a jaw hinge, lip aperture, protrusion and width.
// Keep pressed stops and labiodentals distinct even in a silent render.
const speech: Partial<Record<Shape, [number, number, number, number]>> = {
  viseme_PP: [0, -1, 1.5, -0.05],
  viseme_FF: [0.04, 1.4, -1, 0.07],
  viseme_TH: [0.2, 1, 0, 0.04],
  viseme_DD: [0.16, 0.8, 0, 0.045],
  viseme_kk: [0.33, 0.6, 0, 0.06],
  viseme_CH: [0.11, 1.1, 3.7, -0.17],
  viseme_SS: [0.075, 0.85, 0.4, 0.13],
  viseme_nn: [0.105, 0.28, 0, 0.05],
  viseme_RR: [0.19, 0.65, 2.7, -0.12],
  viseme_aa: [0.92, 1, 0, 0.06],
  viseme_E: [0.42, 1.2, 0, 0.17],
  viseme_I: [0.23, 1.1, 0, 0.23],
  viseme_O: [0.63, 1.2, 4.7, -0.28],
  viseme_U: [0.21, 0.7, 6.7, -0.38]
}

export function animateFace(g: BufferGeometry, fit: Fit, pins: number[]) {
  const { lips, project, floor, eyes, points, frame, c, s, unit, mm } = fit
  const cut = openMouth(g, project, lips)
  const pos = g.attributes.position
  const shapes = names.map((name) => {
    const a = new Float32BufferAttribute(new Float32Array(pos.count * 3), 3)
    a.name = name
    return a
  })
  g.morphTargetsRelative = true
  g.morphAttributes.position = shapes
  const table = new Map(names.map((name, i) => [name, shapes[i]]))
  const boundary = new Set(pins)
  const sides = eyes.map((e, i) => {
    const sign = i ? 1 : -1
    const side = i ? ('Left' as const) : ('Right' as const)
    const iris = points[i ? 473 : 468]
    const brow = points[i ? 334 : 105]
    return {
      e,
      sign,
      side,
      brow: clamp(brow.y, 9, 31),
      iris: iris && Math.abs(iris.x - e.x) < e.r * 0.6 ? iris.x : e.x
    }
  })
  for (let i = 0; i < pos.count; i++) {
    if (boundary.has(i)) continue
    const px = pos.getX(i),
      py = pos.getY(i),
      pz = pos.getZ(i)
    const { x, y } = project(px, py, pz)
    const weight =
      (1 - smoothstep(Math.abs(x), 51, 71)) *
      smoothstep(y, floor - 34, floor + 3) *
      (1 - smoothstep(y, 28, 41)) *
      (1 - smoothstep((fit.apex - pz) / unit, 50, 82))
    if (weight <= 0) continue
    const perPixel = (mm * (1 - pz / frame.distance)) / frame.scale
    const perY = frame.verticalScale ? mm / frame.verticalScale : perPixel
    // Undo projection when adding forward motion. Otherwise the lips
    // would rise on perspective scans simply by sticking out.
    const put = (name: Shape, dx: number, dy: number, dz = 0) => {
      const z = dz * unit
      const u = (c * dx + s * dy) * perPixel - (px * z) / (frame.distance - pz)
      const v =
        (c * dy - s * dx) * perY + (frame.verticalScale ? 0 : ((0.89 - frame.ground - py) * z) / (frame.distance - pz))
      // Exact zeros outside a feature allow sparse glTF accessors.
      // Sub-micrometre displacements are below the scan resolution.
      if (weight * Math.max(Math.abs(u), Math.abs(v), Math.abs(z)) >= 1e-6)
        table.get(name)!.setXYZ(i, weight * u, weight * v, weight * z)
    }
    if (y > -41) {
      for (const { e, sign, side, brow, iris } of sides) {
        const u = (x - e.x) / e.r
        if (Math.abs(u) > 2.2) continue
        const top = e.top(x),
          bottom = e.bottom(x)
        const h = Math.max(0.25, top - bottom)
        const edge = 1 - smoothstep(Math.abs(u), 1.04, 1.29)
        const contact = bottom + 0.34 * h
        const above = Math.max(0, y - top),
          below = Math.max(0, bottom - y)
        // Meet on the lower third of the observed opening. Extend the
        // movement into the skin, leaving the brow and cheek independent.
        const lid = clamp(y, bottom, top) - contact + (y > e.center(x) ? 0.52 : -0.46)
        const closure = -lid * edge * fall(above, 8.1) * fall(below, 6.7)
        put(`eyeBlink${side}`, 0, closure, 1.3 * edge * fall(y - contact, 8))
        put(`eyeWide${side}`, 0, -0.49 * closure, 0.32 * edge * fall(y - contact, 6))
        put(`eyeSquint${side}`, -u * edge * 0.9, 0.48 * closure + 1.2 * edge * fall(y - bottom, 5))
        const gaze = fall(x - iris, e.r * 0.88) * edge * fall(above + below, 4)
        put(`eyeLookIn${side}`, -0.62 * sign * gaze, 0, 0.22 * u * sign * gaze)
        put(`eyeLookOut${side}`, 0.62 * sign * gaze, 0, -0.22 * u * sign * gaze)
        put(`eyeLookUp${side}`, 0, 0.91 * gaze, 0.23 * gaze)
        put(`eyeLookDown${side}`, 0, -1.15 * gaze, -0.2 * gaze)
        const outer = fall(u - sign * 0.59, 0.91) * fall(y - brow, 8.6)
        const down = fall(u + sign * 0.33, 1.17) * fall(y - brow, 8.7)
        put(`browOuterUp${side}`, sign * 0.65 * outer, 6.6 * outer, 1.2 * outer)
        put(`browDown${side}`, -sign * 2.1 * down, -4.2 * down, 1.1 * down)
        const cheek = fall(x - e.x, 15) * fall(y + 16, 11)
        put(`cheekSquint${side}`, sign * cheek, 4.2 * cheek, 2.1 * cheek)
        const nose = fall(x - sign * 13, 8) * fall(y - points[1].y + 1, 10)
        put(`noseSneer${side}`, -sign * 0.8 * nose, 3.8 * nose, 1.3 * nose)
      }
      const arch = fall(Math.abs(x) - 16, 13) * fall(y - (sides[0].brow + sides[1].brow) / 2, 10)
      put('browInnerUp', 0, 7.4 * arch, 1.1 * arch)
    }
    const q = (x - lips.x) / lips.r
    const cutSide = cut.side(i)
    const v = cutSide === undefined ? y - lips.center(x) : 0
    const upper = cutSide ?? v >= 0
    const across = 1 - smoothstep(Math.abs(q), 0.68, 1.88)
    const lip = fall(v, upper ? 9 : 11) * across
    const gap = Math.max(0, 1 - q * q) ** 0.76
    const aperture = gap * fall(v, 9)
    // Carry the whole lower lip with the chin. Let the commissures
    // descend together, leaving a rounded aperture in the middle.
    const hinge = (upper ? 0 : smoothstep(-v, 0, 19)) * (1 - smoothstep(Math.abs(x), 35, 71))
    const lower = upper ? 0 : gap
    const corner = fall(Math.abs(q) - 0.9, 0.43) * fall(v, 16)
    const jaw = 15.8 * hinge + 13.7 * lower * (1 - hinge) + 3.7 * corner
    const pull = -6.5 * hinge - 2.8 * lower * (1 - hinge)
    const round = 1 - smoothstep(Math.abs(q), 0.55, 1.1)
    const puff = fall(Math.abs(x) - 35, 17) * fall(y - fit.seam - 7, 20)
    put('cheekPuff', Math.sign(x) * 4 * puff, 0, 5.2 * puff)
    put('jawOpen', -1.4 * q * corner, -jaw, pull)
    put('jawLeft', 5.5 * (hinge + 0.5 * lip), 0)
    put('jawRight', -5.5 * (hinge + 0.5 * lip), 0)
    put('jawForward', 0, -0.44 * hinge, 5.2 * hinge + 2 * lip)
    put('mouthClose', 0, -0.32 * v * lip, 1.25 * lip)
    put('mouthFunnel', -4.8 * q * lip, -0.19 * jaw + (upper ? 0.85 : 0) * aperture, 4.6 * lip * (0.5 + 0.5 * round))
    put('mouthPucker', -7.4 * q * lip, -0.16 * v * lip, 6.4 * lip * (0.44 + 0.56 * round))
    put('mouthLeft', 6.6 * lip, 0)
    put('mouthRight', -6.6 * lip, 0)
    put('mouthRollLower', 0, upper ? 0 : -0.39 * v * lip, upper ? 0 : -2.5 * aperture)
    put('mouthRollUpper', 0, upper ? -0.43 * v * lip : 0, upper ? -2.5 * aperture : 0)
    put('mouthShrugLower', 0, upper ? 0 : 0.41 * -v * lip, 1.4 * lip)
    put('mouthShrugUpper', 0, upper ? 3 * aperture : 0, 1.85 * lip)
    for (const { side, sign } of sides) {
      const corner = points[sign > 0 ? 291 : 61]
      const drag = fall(x - corner.x, 14) * fall(y - corner.y, 13)
      const half = smoothstep(q * sign, -0.26, 0.57)
      const amount = half * aperture
      put(`mouthSmile${side}`, sign * 5.35 * drag, 6.2 * drag, 1.1 * drag)
      put(`mouthFrown${side}`, sign * 0.87 * drag, -6.1 * drag, -1.2 * drag)
      put(`mouthDimple${side}`, sign * 3.2 * drag, 1.75 * drag, -2.8 * drag)
      put(`mouthStretch${side}`, sign * 6.3 * drag, 0.28 * drag)
      put(`mouthPress${side}`, 0, -0.42 * v * lip * half, lip * half)
      put(`mouthLowerDown${side}`, 0, upper ? 0 : -5.5 * amount, -0.36 * amount)
      put(`mouthUpperUp${side}`, 0, upper ? 4.6 * amount : 0, 0.61 * amount)
    }
    put('tongueOut', 0, -0.48 * jaw, 0.43 * pull)
    for (const [name, [open, part, forward, width]] of phonemes) {
      const spread = width * q * lips.r * lip
      const parting = part > 0 ? (upper ? part * aperture : 0) : -0.38 * v * lip
      const tuck = name === 'viseme_FF' && !upper ? -1.85 * aperture : 0
      put(name, spread, parting - open * jaw, forward * lip * (0.5 + 0.5 * round) + open * pull + tuck)
    }
  }
  return cut.interior(shapes, unit)
}

const phonemes = Object.entries(speech) as [Shape, [number, number, number, number]][]
