import { crown } from './headStyles'
import { Color } from 'three'
import type { Recipe } from './types'
import { Batch, tau, type XYZ } from './headGeometry'

const dark = new Color('#282237'),
  shellWhite = new Color('#fff0d6')
const loop = (cx: number, cy: number, cz: number, r: number, bend = 0): XYZ[] =>
  Array.from({ length: 21 }, (_, i) => {
    const a = (tau * i) / 20,
      x = r * Math.cos(a)
    return [cx + x, cy + r * Math.sin(a), cz - bend * x]
  })

export function glasses(m: Batch, r: Recipe) {
  const trim = dark.clone().lerp(new Color(r.hairColor), 0.3)
  const brass = new Color(r.accent)
  const radius = 0.314 + r.eyeSize * 0.00034
  const base = r.family === 'robot' ? 1.135 : 1.085
  for (const s of [-1, 1]) {
    m.sweep(loop(s * 0.42, 0.094, base, radius, 0.29 * s), 0.032, trim, 48)
    m.sweep(loop(s * 0.42, 0.094, base + 0.019, radius, 0.29 * s), 0.0128, brass, 48)
    m.sweep(
      [
        [s * (0.42 + radius - 0.035), 0.12, base - 0.29 * radius],
        [s * 0.825, 0.12, 0.898],
        [s * 1.046, 0.112, 0.43],
        [s * 1.079, 0.07, -0.03]
      ],
      0.026,
      trim,
      18
    )
    m.oval([s * (0.42 + radius), 0.13, base + 0.035 - 0.29 * radius], [0.032, 0.026, 0.02], brass, 0, 10)
  }
  m.sweep(
    [
      [-0.163, 0.144, base + 0.078],
      [0, 0.207, base + 0.1],
      [0.163, 0.144, base + 0.078]
    ],
    0.025,
    trim
  )
}
export function pods(m: Batch, r: Recipe) {
  const k = 1 + 0.0028 * r.earSize,
    trim = new Color(r.accent),
    light = new Color(r.skin)
  for (const s of [-1, 1]) {
    const blue = new Color(r.hairColor)
    m.oval([s * 1.04, 0.015, -0.1], [0.18, 0.392 * k, 0.386 * k], dark)
    m.oval([s * 1.143, 0.015, -0.1], [0.145, 0.333 * k, 0.332 * k], light)
    m.oval([s * 1.218, 0.015, -0.1], [0.097, 0.259 * k, 0.259 * k], trim)
    m.oval([s * 1.284, 0.015, -0.1], [0.052, 0.184 * k, 0.184 * k], blue)
    m.oval([s * 1.333, 0.015, -0.1], [0.021, 0.076 * k, 0.076 * k], new Color(r.iris))
    for (let t = 0; t < 3; t++) {
      const x = s * (0.53 + t * 0.074)
      m.oval([x, -0.35, 0.99 - t * 0.019], [0.018, 0.044, 0.035], trim, -s * 0.24, 10)
    }
    m.sweep(
      [
        [s * 0.138, 0.919, 0.626],
        [s * 0.17, 1.056, 0],
        [s * 0.18, 1.0, -0.529],
        [s * 0.196, 0.4, -0.936]
      ],
      0.028,
      trim,
      24
    )
  }
  const topY = 1.15 + k * 0.33
  m.sweep(
    [
      [0.82, 0.36, -0.32],
      [0.893, 0.96, -0.338],
      [1.06, topY, -0.375]
    ],
    0.034,
    dark,
    14
  )
  m.oval([1.06, topY, -0.375], [0.109, 0.109, 0.109], trim)
  m.oval([1.062, topY + 0.038, -0.281], [0.04, 0.04, 0.025], shellWhite)
}

export function ears(m: Batch, r: Recipe) {
  const { family } = r
  const k = 1 + r.earSize * 0.0028
  const skin = new Color(r.skin)
  const hollow = skin.clone().lerp(new Color('#bd4946'), 0.46).multiplyScalar(0.61)
  const accent = new Color(r.accent)
  for (const s of [-1, 1]) {
    if (family === 'bear') {
      const rad = 0.363 * k
      m.oval([s * 0.81, 0.79, -0.062], [rad, rad, 0.195], skin, 0, 24)
      m.oval([s * 0.834, 0.82, 0.042], [rad * 0.73, rad * 0.735, 0.12], hollow, 0, 24)
      m.oval([s * 0.833, 0.82, 0.109], [rad * 0.58, rad * 0.57, 0.087], skin.clone().lerp(shellWhite, 0.38))
    } else if (family === 'person') {
      m.oval([s * 0.95, -0.084, 0.008], [0.165 * k, 0.232 * k, 0.129], skin, -s * 0.18, 18)
      m.oval([s * (0.95 + 0.056 * k), -0.085, 0.099], [0.076 * k, 0.131 * k, 0.042], hollow, -s * 0.19)
      m.oval([s * (0.95 + 0.012 * k), -0.118, 0.12], [0.056 * k, 0.081 * k, 0.036], skin)
    } else {
      const rabbit = family === 'rabbit',
        fox = family === 'fox'
      const spread = rabbit ? 0.34 : fox ? 0.29 : 0.78
      const lift = rabbit ? 1.56 : fox ? 0.92 : 0.65
      const rootY = rabbit ? 0.73 : fox ? 0.61 : -0.23
      const rootX = rabbit ? 0.434 : fox ? 0.614 : 0.824
      const darkTip = dark.clone().lerp(new Color(r.hairColor), 0.34)
      const inside = rabbit ? skin.clone().lerp(new Color('#d07872'), 0.61) : fox ? new Color('#ffdcad') : hollow
      const p = (t: number, angle: number, inner: boolean): XYZ => {
        const radius = Math.sin(Math.PI * t) ** (rabbit ? 0.51 : 0.62) * (rabbit ? 1 : 0.19 + 1.8 * (1 - t))
        const taper = rabbit ? 0.211 : fox ? 0.338 : 0.195
        const width = taper * radius * Math.sqrt(k)
        const ax = (rabbit ? s * 0.16 : fox ? s * 0.086 : s * 0.059) * Math.sin(Math.PI * t)
        const midX = s * (rootX + spread * k * t) + ax
        const midY = rootY + lift * k * t
        const midZ = (rabbit ? -0.107 : fox ? -0.09 : -0.023) - t * 0.141 + (rabbit && s === -1 ? 0.267 * t ** 5 : 0)
        const x = width * Math.sin(angle),
          z = width * 0.58 * Math.cos(angle)
        return [midX + x, midY - s * x * (rabbit ? 0.12 : fox ? 0.21 : 0.541), midZ + z + (inner ? 0.025 : 0)]
      }
      m.rings(20, 24, (angle, t) => {
        const shade = fox ? skin.clone().lerp(darkTip, Math.max(0, Math.min(1, (t - 0.648) * 14))) : skin
        m.point(p(t, angle, false), shade)
      })
      m.rings(16, 18, (angle, t) => {
        const lo = 0.09,
          hi = fox ? 0.768 : 0.903
        const inner = t * (hi - lo) + lo
        const arc = Math.asin(0.72 * Math.sin(angle) * Math.sin(Math.PI * t) ** 0.41)
        const point = p(inner, arc, true)
        point[2] += 0.025 * Math.cos(angle)
        m.point(point, inside.clone().lerp(hollow, 0.56 * (1 - t) ** 3))
      })
      if (family === 'elf' && !r.earrings) {
        m.sweep(loop(s * 1.052, -0.23, 0.05, 0.117), 0.024, accent, 32)
        m.oval([s * 1.052, -0.343, 0.064], [0.046, 0.078, 0.047], accent)
        m.oval(p(0.65, -s * 0.4, true), [0.061, 0.061, 0.062], accent)
      }
    }
  }
}

import { extraHair } from './headExtras'
export function haircut(m: Batch, r: Recipe) {
  const cut = r.hair
  if (cut === 'none') return
  if (cut === 'wrap' || cut === 'braids') return crown(m, r)
  const hue = new Color(r.hairColor),
    lit = hue.clone().lerp(shellWhite, 0.036)
  const deep = hue.clone().multiplyScalar(0.61)
  const roomy = r.family === 'bear' || r.family === 'robot'
  const width = roomy ? 1.127 : 1.065
  if (cut === 'crest') {
    m.section = 'HairCrest'
    for (let j = 0; j < 7; j++) {
      const a = -0.75 + j * 0.328
      const y = Math.cos(a),
        z = -Math.sin(a)
      m.sweep(
        [
          [0, 0.78 * y, 0.78 * z],
          [0, 1.027 * y, 1.027 * z],
          [-0.046, 1.205 * y, 1.18 * z - 0.132],
          [0.052, 1.4 * y, 1.29 * z - 0.3]
        ],
        (t) => (0.21 - 0.175 * t ** 3) * (1 - j * 0.026),
        j % 2 ? lit : hue,
        13,
        1,
        12
      )
    }
    return
  }
  // Scalp with a low back edge. Each bob lock fans out below the ear.
  m.rings(
    38,
    22,
    (a, t) => {
      const end = 1.793 - 0.834 * Math.cos(a)
      const angle = (1 - t) * end
      const x = 1.024 * width * Math.sin(a) * Math.sin(angle),
        z = Math.cos(a) * Math.sin(angle) * (r.family === 'robot' ? 1.212 : 1.053)
      m.point([x, 1.123 * Math.cos(angle) + 0.027, z - 0.012], deep)
    },
    false,
    true
  )
  if (extraHair(m, r, width, hue, lit)) return
  if (cut === 'curls') {
    m.section = 'HairFringe'
    for (let j = 0; j < 5; j++) {
      const n = [19, 19, 17, 13, 7][j]
      for (let i = 0; i < n; i++) {
        const a = tau * ((i + 0.51 * j) / n),
          b = (1.859 - 1.087 * Math.cos(a)) * (1 - 0.186 * j)
        const rad = 0.238 + 0.037 * Math.sin(i * 4 + j * 11) + 0.036 * Math.sin(i + j) ** 2
        const x = Math.sin(a) * Math.sin(b) * width,
          y = Math.cos(b) * 1.056 + 0.047,
          z = Math.cos(a) * Math.sin(b) * 0.99
        const shade = hue.clone().lerp(lit, 0.153 + 0.118 * Math.sin(j + 3 * i))
        m.oval([x, y, z], [rad, rad * 1.05, rad], shade, 0, 12)
      }
    }
    m.oval([0, 1.12, -0.072], [0.266, 0.25, 0.254], hue)
    return
  }
  if (cut === 'bob') {
    for (let i = 0; i < 21; i++) {
      m.section = 'HairBob' + Math.floor((i * 5) / 21)
      const a = 1.154 + (i * (tau - 2.308)) / 20
      const x = Math.sin(a),
        z = Math.cos(a)
      const y = -1.018 + 0.105 * Math.sin(a * 3) + 0.041 * Math.sin(a * 17)
      const lock: XYZ[] = [
        [x * 0.65, 0.76, z * 0.5],
        [x * 0.94, 0.39, z * 0.94],
        [x * 1.014, -0.38, z * 0.974],
        [x * 1.15, y + 0.078, z * 0.91],
        [x * 1.091, y, z * 0.837]
      ]
      m.sweep(lock, (t) => 0.183 - 0.09 * t ** 7, i % 3 === 0 ? lit : hue, 17, 1.11, 10)
    }
  }
  m.section = cut === 'short' ? 'HairFringe' : ''
  // Asymmetric overlapping swept bangs with tapered ends.
  for (let i = 0; i < 7; i++) {
    const x = -0.8 + i * 0.2
    const y = 0.72 + 0.04 * Math.cos(i * 1.33)
    const start = x * 0.37 + 0.32
    const end = x - 0.056
    const front = 0.89 * Math.sqrt(Math.max(0.06, 1 - end * end))
    m.sweep(
      [
        [start, 0.821, -0.27],
        [start * 0.97, 1.023, 0.27],
        [x * 0.69 + 0.126, 0.941, 0.641],
        [x, y, front * 0.996],
        [end, y - 0.188, front * 1.053]
      ],
      (t) => (0.193 + 0.054 * Math.sin(t * Math.PI)) * (1 - 0.68 * t ** 4),
      i % 3 === 2 ? lit : hue,
      17,
      0.82,
      11
    )
  }
  for (const s of [-1, 1]) {
    m.sweep(
      [
        [s * 0.288, 0.935, 0.021],
        [s * 0.724, 0.727, 0.205],
        [s * 0.889, 0.474, 0.31],
        [s * 0.987, 0.186, 0.198],
        [s * 0.953, -0.133, 0.203]
      ],
      (t) => 0.238 - 0.201 * t ** 2,
      hue,
      14,
      0.94
    )
  }
}
