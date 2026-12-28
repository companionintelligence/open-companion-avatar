import { Color } from 'three'
import type { Recipe } from './types'
import type { Batch, XYZ, Deltas } from './headGeometry'
import { ageOf, jawWidth } from './headFace'

type Surface = (x: number, y: number) => number
const silver = new Color('#ded7d3')
export function complexion(m: Batch, r: Recipe, front: Surface) {
  const skin = new Color(r.skin),
    age = ageOf(r)
  const noseScale = 1 + (r.noseSize ?? 0) * 0.0037
  const nose = skin.clone().lerp(new Color('#ec8367'), 0.115)
  m.oval(
    [0, -0.117, front(0, -0.117) - 0.024],
    [(0.096 + 0.015 * age) * noseScale, (0.081 + 0.019 * age) * noseScale, (0.092 + 0.017 * age) * noseScale],
    nose,
    0,
    24
  )
  const shade = skin.clone().multiplyScalar(0.41)
  if (skin.r + skin.g + skin.b < 0.071) shade.lerp(new Color('#dd9b71'), 0.17)
  const lines = skin.clone().lerp(shade, 0.54 * age)
  for (const side of [-1, 1]) {
    // Scatter a small asymmetric constellation on each cheek.
    if (r.freckles !== false) {
      for (let j = 0; j < (r.freckles ? 13 : 3); j++) {
        const angle = 2.4 * j + 0.61 * side
        const x = side * (r.freckles ? 0.49 + 0.081 * Math.sqrt(j) * Math.cos(angle) : 0.518 + j * 0.064)
        const y = r.freckles ? -0.228 + 0.036 * Math.sqrt(j) * Math.sin(angle) : -0.161 + (j === 1 ? 0.052 : 0)
        const radius = 0.016 + 0.005 * Math.sin(j * 6.86 + side)
        m.disk(9, 2, (u, v) => {
          const px = x + u * radius,
            py = y + v * radius
          m.point([px, py, front(px, py) + 0.007], shade)
        })
      }
    }
    if (age <= 0.14) continue
    const arc = (x0: number, y0: number, x1: number, y1: number, bend: number, thick = 0.009) => {
      const points: XYZ[] = Array.from({ length: 9 }, (_, i) => {
        const t = i / 8,
          x = side * (x0 + (x1 - x0) * t)
        const y = y0 + (y1 - y0) * t + bend * t * (1 - t) * 4
        return [x, y, front(x, y) + 0.006]
      })
      m.sweep(points, (t) => thick * age * (0.38 + 0.62 * Math.sin(Math.PI * t)), lines, 10, 1, 6)
    }
    const margin = 0.415 + 0.181 * (1 + r.eyeSize * 0.0021)
    arc(margin, 0.033, margin + 0.105, 0.042, -0.009, 0.011)
    arc(margin + 0.011, 0.013, margin + 0.081, -0.029, 0.004)
    arc(0.308, -0.073 - r.eyeSize * 0.00033, 0.543, -0.071 - r.eyeSize * 0.00033, -0.044)
    if (!r.facialHair || r.facialHair === 'none') arc(0.274, -0.265, 0.349, -0.459, 0.012, 0.012)
    if (age > 0.65) arc(0.012, 0.521, 0.251, 0.544, -0.013, 0.007)
  }
}

// Facial hair travels with the upper lip and jaw. The values correspond to
// the opening of each mouth shape in headFace, with reduced chin travel.
export function whiskerMotion(x: number, y: number): Deltas {
  const lower = y < -0.431 || Math.abs(x) > 0.405,
    center = Math.max(0, 1 - Math.abs(x) * 1.55)
  const fall = lower ? -0.088 - 0.039 * center : 0.018 + 0.02 * center
  const d: Deltas = {
    jawOpen: [0, fall, fall * 0.19],
    viseme_aa: [0, fall * 0.93, 0],
    viseme_O: [0, fall * 0.72, 0],
    viseme_E: [0, fall * 0.48, 0],
    viseme_U: [0, fall * 0.33, 0],
    mouthFunnel: [0, fall * 0.49, 0],
    jawForward: [0, 0, lower ? 0.036 : 0.012],
    mouthPucker: [-x * center * 0.14, fall * 0.17, center * 0.038]
  }
  if (!lower) {
    const side = x > 0 ? 'Left' : 'Right'
    d['mouthSmile' + side] = [x * 0.12, 0.013 + 0.042 * (1 - center), 0]
    d['mouthUpperUp' + side] = [0, 0.038 * center, 0]
  }
  return d
}

export function whiskers(m: Batch, r: Recipe, front: Surface) {
  const grey = Math.max(0, ageOf(r)) ** 2
  const base = new Color(r.hairColor).lerp(silver, 0.5 * grey)
  const contrast = base.clone().multiplyScalar(0.59)
  const lit = base.clone().lerp(silver, 0.062 + 0.29 * grey)
  if (r.facialHair === 'beard') {
    // Build the beard from the same jaw profile as the face. Each edge
    // returns into the skin to avoid a floating seam at the jaw or chin.
    m.sheet(94, 23, (u, row) => {
      const side = u * 2 - 1,
        t = Math.abs(side),
        v = row / 22
      const upper = -0.521 + 0.395 * t ** 3.05 - 0.037 * Math.sin(t * 5.3) ** 2
      const lower = -1.033 + 0.239 * t * t
      const y = lower * (1 - v) + upper * v
      const x = side * 0.996 * jawWidth(r, y)
      const z = front(x, y)
      const comb = Math.cos(49 * side + 1.45 * v * Math.sin(4 * side))
      const border = Math.min(1, 1.7 * row, 1.4 * (22 - row), 34 * (1 - t))
      const bulk = (0.056 + 0.115 * (1 - t * t) * (1 - v) + 0.012 * comb) * border - 0.028 * (1 - border)
      m.point(
        [x * (1 + bulk), y * (1 + bulk), z * (1 + bulk)],
        base.clone().lerp(comb > 0 ? lit : contrast, 0.42 * Math.abs(comb))
      )
    })
  }
  for (const s of [-1, 1]) {
    const path: XYZ[] = [
      [-0.015, -0.256, 0.017],
      [0.092, -0.247, 0.057],
      [0.204, -0.267, 0.055],
      [0.306, -0.252, 0.043],
      [0.365, -0.196, 0.029]
    ]
    const turn = path.map(([x, y, z]): XYZ => [s * x, y, front(x, y) + z])
    m.sweep(turn, (t) => 0.063 * (1 - 0.84 * t ** 2), base, 26, 1.02, 14)
    m.sweep(
      turn.map(([x, y, z], i) => [x, y + 0.022, z + 0.05 - 0.0025 * i * i]),
      (t) => 0.01 * (1 - 0.7 * t),
      lit,
      21
    )
  }
}
