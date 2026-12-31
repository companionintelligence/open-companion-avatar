import { Color } from 'three'
import type { Batch, XYZ } from './headGeometry'
import type { Recipe } from './types'
const tau = 2 * Math.PI

export function adorn(m: Batch, r: Recipe, surface: (x: number, y: number) => number) {
  const metal = new Color(r.jewelry ?? '#ffd077')
  const gem = new Color(r.accent)
  const ivory = new Color('#fff6dd')
  const loop = (x: number, y: number, z: number, rad: number, gauge: number) => {
    const points: XYZ[] = Array.from({ length: 25 }, (_, i) => [
      x + rad * Math.sin((i * tau) / 24),
      y + rad * Math.cos((i * tau) / 24),
      z
    ])
    m.sweep(points, gauge, metal, 36)
  }
  if (r.family === 'person' || r.family === 'elf') {
    if (r.noseRing) loop(0, -0.179 - (r.noseSize ?? 0) * 0.0002, surface(0, -0.165) + 0.036, 0.06, 0.014)
    for (const s of [-1, 1]) {
      const x = s * (r.family === 'elf' ? 1.05 : 0.954 + 0.05 * (1 + r.earSize * 0.0028))
      const y = r.family === 'elf' ? -0.188 : -0.084 - 0.153 * (1 + r.earSize * 0.0028)
      if (!r.earrings || r.earrings === 'none') continue
      m.oval([x, y, 0.095], [0.051, 0.051, 0.057], metal)
      if (r.earrings === 'hoops') {
        loop(x, y - 0.155, 0.109, 0.166, 0.028)
      } else {
        m.oval([x, y - 0.091, 0.114], [0.016, 0.093, 0.016], metal)
        if (r.earrings === 'stars') {
          for (let i = 0; i < 5; i++) {
            const a = (tau * i) / 5
            m.oval(
              [x - 0.051 * Math.sin(a), y - 0.194 + 0.051 * Math.cos(a), 0.119],
              [0.041, 0.085, 0.031],
              metal,
              a,
              10
            )
          }
        } else {
          m.oval([x, y - 0.214, 0.109], [0.074, 0.123, 0.07], gem)
          m.oval([x - 0.022, y - 0.18, 0.166], [0.019, 0.031, 0.013], ivory)
        }
      }
    }
  }
  if (!r.clip || r.clip === 'none') return
  const z = ['curls', 'bob', 'braids', 'wrap', 'quiff', 'short'].includes(r.hair)
    ? 0.836
    : r.hair === 'none'
      ? 0.51
      : 0.69
  const x = -0.696,
    y = 0.61
  // The stem reaches into the scalp behind the decoration.
  m.oval([x, y, z - 0.241], [0.107, 0.054, 0.265], metal, -0.61)
  if (r.clip === 'daisy') {
    for (let i = 0; i < 8; i++) {
      const a = (tau * i) / 8
      m.oval([x - Math.sin(a) * 0.133, y + Math.cos(a) * 0.133, z], [0.064, 0.132, 0.043], ivory, a)
    }
    m.oval([x, y, z + 0.047], [0.096, 0.096, 0.064], gem)
  } else if (r.clip === 'bow') {
    for (const s of [-1, 1]) {
      m.oval([x + s * 0.164, y + s * 0.051, z], [0.199, 0.141, 0.072], gem, s * 0.6 + 0.35)
      m.oval([x + s * 0.11, y - 0.134, z - 0.036], [0.084, 0.175, 0.028], gem, s * 0.54)
    }
    m.oval([x, y, z + 0.059], [0.107, 0.107, 0.073], metal)
  } else
    for (let i = 0; i < 2; i++) m.oval([x - 0.06 * i, y + 0.096 * i, z], [0.213, 0.039, 0.033], i ? gem : metal, -0.51)
}

export function extraHair(m: Batch, r: Recipe, width: number, hue: Color, lit: Color) {
  if (r.hair === 'puffs') {
    m.section = 'HairCrest'
    for (const s of [-1, 1]) {
      const x = s * 0.836,
        y = 0.923
      m.oval([x, y, -0.16], [0.51, 0.5, 0.49], hue)
      for (let i = 0; i < 42; i++) {
        const a = i * 2.4,
          h = 1 - (2 * (i + 0.5)) / 42,
          d = Math.sqrt(1 - h * h)
        const rad = 0.17 + 0.04 * Math.cos(i * 1.8)
        m.oval(
          [x + 0.428 * Math.sin(a) * d, y + 0.4 * h, -0.13 + 0.411 * Math.cos(a) * d],
          [rad, rad, rad],
          i % 4 ? hue : lit,
          0,
          10
        )
      }
    }
    return true
  }
  if (r.hair === 'quiff') {
    m.section = 'HairFringe'
    for (let i = 0; i < 12; i++) {
      const t = i / 11,
        x = t * 1.62 - 0.81
      m.sweep(
        [
          [x, 0.65, 0.52 - 0.32 * x * x],
          [x - 0.06, 0.858, 0.77 - 0.3 * x * x],
          [x * 0.98 + 0.23, 1.27 - 0.26 * t, 0.49],
          [x * 0.7 + 0.26, 1.12 - 0.15 * t, -0.11],
          [x * 0.4, 0.7, -0.58]
        ],
        (t) => 0.165 - 0.044 * t,
        i % 3 ? lit : hue,
        21
      )
    }
    return true
  }
  const loc = r.hair === 'locs'
  if (!loc && r.hair !== 'waves') return false
  const count = loc ? 27 : 19
  for (let i = 0; i < count; i++) {
    m.section = 'HairBob' + Math.floor((5 * i) / count)
    const a = 1.01 + ((tau - 2.02) * i) / (count - 1)
    const x = Math.sin(a),
      z = Math.cos(a)
    const end = (loc ? 1.12 : 1.44) + Math.sin(i * 8) * 0.17
    const path: XYZ[] = [
      [x * 0.19, 1.089, z * 0.18],
      [x * 0.71, 0.853, z * 0.78],
      [x * width, 0.39, z]
    ]
    for (let j = 0; j <= 9; j++) {
      const t = j / 9
      const wave = loc ? 0.027 * Math.cos(t * 4 + i) : 0.116 * Math.sin(t * 8 + 2 * a)
      const span = width + 0.13 * t + wave
      path.push([x * span, -end * t, z * (1 + wave) - 0.21 * t])
    }
    m.sweep(path, (t) => (loc ? 0.106 : 0.211) * (1 - (loc ? 0.14 : 0.77) * t ** 5), i % 3 ? hue : lit, 32, 1, 10)
    if (loc && i % 4 === 0) m.oval(path[9], [0.116, 0.076, 0.114], new Color(r.accent))
  }
  return true
}
