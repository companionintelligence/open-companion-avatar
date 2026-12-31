import { Color } from 'three'
import type { Recipe } from './types'
import { Batch, type Deltas, type XYZ } from './headGeometry'

const clamp = (x: number) => Math.min(1, Math.max(0, x))
const spow = (a: number, e: number) => Math.sign(a) * Math.abs(a) ** e
const ink = new Color('#211a2a'),
  paper = new Color('#fff8e9')
export const isAnimal = (r: Recipe) => ['fox', 'rabbit', 'bear'].includes(r.family)

export function ageOf(r: Recipe) {
  return r.family === 'person' || r.family === 'elf' ? (r.age ?? 0) / 100 : 0
}

export function jawWidth(r: Recipe, y: number) {
  const robot = r.family === 'robot',
    animal = isAnimal(r)
  const width = robot ? 1.06 : r.family === 'bear' ? 1.1 : r.family === 'fox' ? 1.065 : 0.985
  const n = robot ? 3.45 : 2.24
  const profile = Math.max(0, 1 - Math.abs(y / 1.05) ** n) ** (1 / n)
  // Younger cheeks are rounder, with less taper at the jaw. Wide/narrow
  // designs also vary the contour rather than stretching the whole bust.
  const taper = animal || robot ? 0.04 : 0.18 + 0.117 * ageOf(r) - 0.0006 * (r.faceWidth ?? 0) - 0.00155 * (r.jaw ?? 0)
  return width * profile * (1 - clamp(-y) * taper)
}
export function shell(face: Batch, r: Recipe) {
  const robot = r.family === 'robot',
    animal = isAnimal(r),
    fox = r.family === 'fox'
  const base = new Color(r.skin)
  const age = ageOf(r)
  const n = robot ? 3.45 : 2.24
  const profile = (y: number) => Math.max(0, 1 - Math.abs(y / 1.05) ** n) ** (1 / n)
  const jaw = (y: number) => jawWidth(r, y)
  const muzzle = (x: number, y: number) => Math.exp(-((x / 0.42) ** 2 + ((y + 0.32) / 0.32) ** 2))
  const extra = (x: number, y: number) =>
    animal
      ? muzzle(x, y) * (fox ? 0.34 : 0.22)
      : robot
        ? 0
        : (0.044 + 0.035 * age) * Math.exp(-((x / 0.2) ** 2 + ((y + 0.08) / 0.27) ** 2))
  const depth = (x: number, y: number) =>
    0.94 * profile(y) * Math.max(0, 1 - Math.abs(x / Math.max(0.01, jaw(y))) ** n) ** (1 / n) + extra(x, y)
  const chin = paper.clone().lerp(base, 0.085)
  const warm = base.clone().lerp(new Color(r.blush ?? '#e35251'), r.blush ? 0.66 : 0.29)
  const shadow = r.shadow && new Color(r.shadow)
  const layer = shadow ? 88 : robot ? 40 : 52
  face.rings(layer, shadow ? 56 : robot ? 26 : 34, (a, t) => {
    const y = -1.05 * Math.cos(t * Math.PI)
    const x = jaw(y) * spow(Math.sin(a), 2 / n)
    const z = 0.94 * profile(y) * spow(Math.cos(a), 2 / n)
    const paint = base.clone()
    if (z > 0 && !robot) {
      const blush = Math.exp(-(((Math.abs(x) - 0.565) / 0.245) ** 2 + ((y + 0.185) / 0.155) ** 2))
      paint.lerp(warm, blush * (1 - 0.48 * age))
      if (shadow) {
        const dx = Math.abs(x) - 0.415
        const dy = y - 0.233 - dx * (r.eyeTilt ?? 0) * 0.0025
        paint.lerp(shadow, 0.94 * Math.exp(-((dx / 0.213) ** 2 + (dy / 0.106) ** 2)))
      }
    }
    paint.multiplyScalar(0.84 + 0.16 * clamp((y + 0.87) / 0.8))
    face.point([x, y, z + (z > 0 ? extra(x, y) * clamp(z * 4) : 0)], paint)
  })
  if (animal) {
    // A separate boundary follows the muzzle highlight. A low-resolution
    // colour gradient on the cranium leaves a stair-step edge in profile.
    face.disk(56, 16, (u, v) => {
      const y = fox ? -0.55 + 0.38 * v + 0.43 * u * u : -0.38 + 0.39 * v
      const x = fox ? jaw(y) * Math.sin(1.43 * u) : 0.52 * u
      const z = depth(x, y)
      face.point([x, y, z + 0.01], chin.clone().multiplyScalar(0.98 - 0.09 * u * u))
    })
  }
  if (robot) {
    const visor = (a: number, t: number, k: number) => {
      const x = 0.91 * spow(Math.cos(a), 0.57) * t,
        y = 0.018 + 0.62 * spow(Math.sin(a), 0.57) * t
      const shade = new Color('#122239').lerp(new Color('#485470'), clamp(y) * 0.52)
      face.point([x, y, depth(x, y) + k], shade)
    }
    face.rings(56, 12, (a, t) => visor(a, 1 - t, 0.013 + 0.035 * Math.sqrt(t)), false, true)
  }
  return (x: number, y: number) => depth(x, y) + (robot ? 0.055 : animal ? 0.01 * clamp((-0.12 - y) * 6) : 0)
}

export function eyes(batch: Batch, r: Recipe, surface: (x: number, y: number) => number) {
  const robot = r.family === 'robot',
    animal = isAnimal(r)
  const iris = new Color(r.iris)
  const lash = robot ? new Color('#326374') : ink
  const white = robot ? new Color('#96fff3') : paper
  const age = ageOf(r)
  const brow = robot
    ? white
    : new Color(r.hairColor).lerp(ink, 0.56).lerp(new Color('#b7afae'), Math.max(0, age) ** 2 * 0.49)
  const scale = 1 + r.eyeSize * 0.0021
  const w = (robot ? 0.126 : animal ? 0.146 : 0.164) * scale,
    h = (robot ? 0.165 : animal ? 0.162 : 0.163 - 0.029 * age) * scale
  for (const s of [-1, 1]) {
    const side = s === 1 ? 'Left' : 'Right'
    const cx = s * 0.415,
      cy = 0.102
    const tilt = (a: number) => s * a * (r.eyeTilt ?? 0) * 0.00049
    const blink = (a: number) => tilt(a) + cy + 0.022 * a * a - 0.011
    const gaze = 0.048 * scale
    batch.bind('Head')
    // One drawing surface per eye including a dark outside rim, a thin
    // upper lash and separate iris, pupil and catch lights.
    const patch = (
      ox: number,
      oy: number,
      rx: number,
      ry: number,
      z: number,
      color: Color | ((x: number, y: number, r: number) => Color),
      mobile = false,
      detail = 24
    ) => {
      batch.disk(detail, detail >= 20 ? 6 : 3, (u, v, radius) => {
        const lx = ox + rx * u,
          ly = oy + ry * v,
          x = cx + w * lx,
          y = cy + h * ly + tilt(lx)
        const focus = Math.max(0, 1 - (lx * lx + ly * ly) * 0.65)
        const d = 0.044 * focus
        const b = blink(lx) - y
        const rim = blink(lx) + ly * 0.017
        const inner = mobile ? -0.013 : color === lash ? 0.012 : -0.003
        const target = surface(x, rim) + inner
        const point = surface(x, y) + z + d
        const deltas: Deltas = {
          ['eyeBlink' + side]: [0, b + ly * 0.017, target - point],
          ['eyeWide' + side]: [0, 0.18 * ly * h, 0],
          ['eyeSquint' + side]: [0, b * 0.32, 0],
          ['cheekSquint' + side]: [0, 0.1 * h * clamp(1 - ly), 0]
        }
        if (mobile) {
          for (const [dir, dx, dy] of [
            ['Out', s * gaze, 0],
            ['In', -s * gaze, 0],
            ['Up', 0, gaze * 0.69],
            ['Down', 0, -gaze * 0.69]
          ] as const) {
            deltas['eyeLook' + dir + side] = [dx, dy, surface(x + dx, y + dy) - surface(x, y)]
          }
        }
        batch.point([x, y, point], typeof color === 'function' ? color(u, v, radius) : color, deltas)
      })
    }
    patch(0, 0.052, 1.095, 1.12, 0.015, lash)
    if (r.eyeliner) {
      batch.sheet(16, 2, (p, k) => {
        const t = s < 0 ? 1 - p : p
        const u = 0.53 + t * 1.15
        const x = cx + s * w * u
        const y =
          cy + tilt(s * u) + h * (0.28 + 0.66 * (1 - t) ** 2 + 0.43 * t ** 3 + (k - 0.5) * 0.41 * (1 - t * 0.98))
        const z = surface(x, y) + 0.026
        const closed = blink(s * u) + h * (0.39 * t ** 3 + (k - 0.5) * 0.22 * (1 - t * 0.98))
        batch.point([x, y, z], lash, { ['eyeBlink' + side]: [0, closed - y, surface(x, closed) + 0.018 - z] })
      })
    }
    if (!robot) patch(0, -0.012, 1, 1, 0.023, white)
    batch.bind(side + 'Eye')
    if (robot) {
      patch(0, 0, 0.75, 0.86, 0.033, white, true)
      patch(0, 0.05, 0.53, 0.78, 0.042, new Color('#e0ffff'), true)
    } else {
      patch(-0.045 * s, 0.014, 0.78, 0.91, 0.032, ink, true)
      patch(
        -0.045 * s,
        0.004,
        0.67,
        0.8,
        0.039,
        (_u, v, rad) => iris.clone().lerp(ink, clamp(0.26 + v * 0.48 + rad ** 5 * 0.23)),
        true
      )
      patch(-0.045 * s, 0.074, 0.46, 0.6, 0.047, new Color('#151424'), true)
      patch(-0.27, 0.43, 0.22, 0.205, 0.064, new Color('#ffffff'), true, 14)
      patch(0.3, -0.245, 0.097, 0.101, 0.061, new Color('#e5f4ff'), true, 10)
    }
    batch.bind('Head')
    batch.disk(26, 4, (u, v) => {
      const x = cx + u * 0.189
      const y =
        cy +
        0.152 +
        h * 0.72 +
        (0.045 + 0.00054 * (r.browArch ?? 0)) * (1 - u * u) -
        s * u * 0.016 +
        v * (0.031 + 0.011 * age - 0.009 * s * u)
      const shift = (dy: number): XYZ => [0, dy, surface(x, y + dy) - surface(x, y)]
      batch.point([x, y, surface(x, y) + 0.014], brow, {
        ['browDown' + side]: shift(-0.072 + 0.046 * u * s),
        ['browOuterUp' + side]: shift(0.095 * (0.5 + 0.5 * u * s)),
        browInnerUp: shift(0.102 * (0.5 - 0.5 * u * s))
      })
    })
  }
}

type Articulation = [number, number, number?]
// Width factor, extra aperture, extension. The resting mouth line and
// speech share a parameterization so lip closures meet on the same curve.
const vowels: Record<string, Articulation> = {
  jawOpen: [0.98, 0.145],
  mouthClose: [1, -0.017],
  mouthPucker: [0.43, 0.026, 0.08],
  mouthFunnel: [0.68, 0.069, 0.064],

  viseme_PP: [1, -0.019],
  viseme_FF: [0.98, 0.019],
  viseme_TH: [0.86, 0.041],
  viseme_DD: [1.04, 0.041],
  viseme_kk: [1, 0.065],
  viseme_CH: [0.75, 0.044, 0.019],
  viseme_SS: [1.11, 0.017],
  viseme_nn: [0.98, 0.023],
  viseme_RR: [0.71, 0.037, 0.034],
  viseme_aa: [0.97, 0.134],
  viseme_E: [1.17, 0.067],
  viseme_I: [1.12, 0.029],
  viseme_O: [0.62, 0.108, 0.046],
  viseme_U: [0.46, 0.045, 0.074]
}
export function mouth(batch: Batch, r: Recipe, surface: (x: number, y: number) => number) {
  const animal = isAnimal(r),
    robot = r.family === 'robot'
  const w = animal ? 0.193 : robot ? 0.19 : 0.221
  const mid = animal ? -0.487 : robot ? -0.29 : -0.392
  const lipstick = animal
    ? ink
    : r.lipstick
      ? new Color(r.lipstick)
      : new Color(r.skin).lerp(new Color('#843748'), 0.68)
  const oral = robot ? new Color('#b9fffc') : new Color('#4d1a29')
  // Share the boundaries between tongue, teeth and lips. Co-located
  // surfaces would flicker as the mouth rounds or opens into a vowel.
  const edge = animal || robot ? oral : lipstick,
    teeth = robot ? oral : paper
  const tongue = robot ? oral : lipstick.clone().lerp(new Color('#ff868d'), 0.6)
  // Resting height, open height, colour. The tongue and teeth occupy
  // narrow bands inside the lip line until the jaw opens.
  const bands: [number, number, Color][] = [
    [-0.036, -1, edge],
    [-0.026, -1, edge],
    [-0.024, -1, oral],
    [-0.021, -0.942, tongue],
    [-0.02, -0.657, tongue],
    [-0.019, -0.62, oral],
    [0.017, 0.5, oral],
    [0.018, 0.54, teeth],
    [0.019, 0.85, teeth],
    [0.02, 0.92, oral],
    [0.023, 1, oral],
    [0.025, 1, edge],
    [0.028, 1, edge]
  ]
  batch.sheet(36, bands.length, (p, index) => {
    const u = 1.998 * p - 0.999,
      x = u * w,
      arch = 0.04 * u * u
    const [rest, open, shade] = bands[index]
    const aperture = Math.sqrt(1 - u * u)
    const lip = index < 2 || index > 10
    const fullness = (r.lipstick ? 0.019 : r.lipSize ? 0.01 : 0) + (r.lipSize ?? 0) * 0.00017
    const y =
      mid +
      arch +
      (rest + (lip ? Math.sign(rest) * Math.max(-0.001, fullness) * (index === 0 || index === 12 ? 1 : 0.33) : 0)) *
        aperture
    const z = surface(x, y) + 0.018 + 0.007 * aperture
    const delta = (dx: number, dy: number, dz = 0): XYZ => [dx, dy, surface(x + dx, y + dy) - surface(x, y) + dz]
    const lower = (1 - open) * 0.5,
      upper = 1 - lower
    const shifts: Deltas = {
      mouthLeft: delta(0.071, 0),
      mouthRight: delta(-0.071, 0),
      jawForward: delta(0, 0, 0.028),
      jawLeft: delta(0.035 * lower, 0),
      jawRight: delta(-0.035 * lower, 0),
      mouthRollUpper: delta(-0.06 * x * upper, -0.011 * upper),
      mouthRollLower: delta(-0.06 * x * lower, 0.011 * lower),
      mouthShrugUpper: delta(0, 0.056 * upper * aperture, 0.016 * upper),
      mouthShrugLower: delta(0, 0.032 * lower * aperture, 0.015 * lower),
      tongueOut: delta(0, 0.084 * (open - 0.46) * aperture, index === 3 || index === 4 ? 0.065 * aperture : 0)
    }
    for (const [key, [k, extra, forward]] of Object.entries(vowels)) {
      const opening = extra < 0 ? ((rest * extra) / 0.026) * aperture : extra * (open * aperture - 0.51)
      shifts[key] = delta((k - 1) * x, opening, forward)
    }
    for (const s of [-1, 1]) {
      const side = s > 0 ? 'Left' : 'Right'
      const edge = clamp(0.5 + s * u * 0.5)
      shifts['mouthPress' + side] = delta(0, -0.51 * edge * rest * aperture, 0.008 * edge)
      shifts['mouthDimple' + side] = delta(0.056 * u * edge, 0.022 * edge, -0.01 * u * u * edge)
      shifts['mouthSmile' + side] = delta(0.084 * u * edge, 0.074 * u * u * edge)
      shifts['mouthFrown' + side] = delta(-0.018 * u * edge, -0.142 * u * u * edge)
      shifts['mouthStretch' + side] = delta(0.091 * u * edge, 0)
      shifts['mouthLowerDown' + side] = delta(0, -0.08 * edge * aperture * clamp(-open))
      shifts['mouthUpperUp' + side] = delta(0, 0.071 * edge * aperture * clamp(open))
    }
    batch.point([x, y, z], shade, shifts)
  })
}
