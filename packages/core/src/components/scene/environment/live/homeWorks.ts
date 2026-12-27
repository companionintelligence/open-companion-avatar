import { CylinderGeometry, Group, Mesh, MeshStandardMaterial } from 'three'
import { assemble, box, cyl, group, lamp, luminous, ring, wire } from '../museum/kit'
import type { JourneyScene } from './episodes'

// All dimensions are metres. Front is +Z. Fixtures mount on a real wall,
// existing work surface, or a reserved (unwalkable) piece of floor.
const iron = '#222831',
  steel = '#bbc7cc',
  honey = '#dda467',
  oak = '#8e5531',
  walnut = '#4a2a23',
  gold = '#f6c96a',
  paper = '#fff1ce',
  blue = '#163142',
  terracotta = '#ba5944',
  patina = '#397f75'
const sides = [-1, 1]
const tau = Math.PI * 2
const styles = [
  { paint: patina, trim: '#d08b51', light: '#94f4e3', split: false },
  { paint: '#b53429', trim: gold, light: '#ffc672', split: true }
]
type Finish = (typeof styles)[number]
type Maker = (g: Group, f: Finish) => void
type Site = readonly [
  build: Maker,
  x: number,
  y: number,
  z: number,
  yaw: number,
  scale: number,
  base?: 'mast' | 'legs' | 'wall' | 'bench'
]

function taper(g: Group, c: string, x: number, y: number, z: number, top: number, base: number, height: number) {
  const m = new Mesh(new CylinderGeometry(top, base, height, 24), new MeshStandardMaterial({ color: c }))
  m.userData.batch = 'solid'
  m.position.set(x, y, z)
  g.add(m)
  return m
}

function dial(g: Group, radius: number, count: number, color: string, divisions: number) {
  for (let i = 0; i < count; i++) {
    const h = i % divisions === 0 ? 0.045 : 0.019
    const a = (tau * i) / count
    box(g, color, Math.sin(a) * (radius - h / 2), Math.cos(a) * (radius - h / 2), 0.006, 0.009, h, 0.009).rotation.z =
      -a
  }
}
function frame(g: Group, f: Finish, width: number, height: number, back = blue) {
  box(g, walnut, 0, 0, -0.015, width + 0.036, height + 0.036, 0.067, 0.016)
  box(g, f.trim, 0, 0, 0.024, width + 0.019, height + 0.019, 0.014)
  box(g, back, 0, 0, 0.032, width, height, 0.01)
  for (const s of sides)
    for (const t of sides) cyl(g, steel, s * (width / 2 - 0.017), t * (height / 2 - 0.017), 0.04, 0.006, 0.009, 'z', 8)
}
function clockFace(g: Group, f: Finish, style: 'dial' | 'star' | 'sun' | 'compass' = 'dial') {
  const cosmos = style === 'star' || style === 'sun'
  cyl(g, iron, 0, 0, 0, 0.393, 0.11, 'z', 48)
  cyl(g, cosmos ? blue : paper, 0, 0, 0.054, 0.38, 0.008, 'z', 48)
  ring(g, f.trim, 0, 0, 0.055, 0.387, 0.022)
  const face = group(g, 0, 0, 0.06)
  const ink = cosmos ? gold : blue
  dial(face, 0.353, cosmos ? 48 : 60, ink, cosmos ? 4 : 5)
  ring(face, f.paint, 0, 0, 0.008, 0.293, 0.006)
  if (style === 'star') {
    for (let i = 1; i <= 3; i++) ring(face, f.trim, 0, 0, 0.01, 0.066 * i, 0.003)
    for (let i = 1; i < 31; i++) {
      const a = i * 2.4,
        r = 0.26 * Math.sqrt(i / 31)
      lamp(face, i % 3 ? paper : f.light, r * Math.cos(a), r * Math.sin(a), 0.017, i % 3 ? 0.005 : 0.012)
    }
    wire(
      face,
      steel,
      0.0025,
      [-0.22, -0.13, -0.05, 0.031, 0.12, 0.21].map((x, i) => [x, 0.12 * Math.sin(i + 1), 0.019])
    )
  } else if (style === 'sun') {
    cyl(face, gold, 0, 0, 0.012, 0.063, 0.014, 'z')
    for (let i = 1; i < 4; i++) {
      const r = 0.068 * i + 0.068
      ring(face, f.trim, 0, 0, 0.012, r, 0.003)
      lamp(face, f.light, Math.cos(4 * i) * r, Math.sin(4 * i) * r, 0.021, 0.015)
    }
  } else if (style === 'compass') {
    for (const s of sides) {
      const leg = group(face, 0, 0.21, 0.021)
      leg.rotation.z = (f.split ? 0.6 : 0.41) * s
      box(leg, ink, 0, -0.219, 0, 0.038, 0.438, 0.016, 0.008)
      taper(leg, f.trim, 0, -0.48, 0, 0.018, 0.001, 0.086)
    }
    cyl(face, f.trim, 0, 0.21, 0.043, 0.046, 0.024, 'z')
    box(face, f.trim, 0, -0.073, 0.051, 0.326, 0.022, 0.011)
    return
  }
  if (style !== 'star') {
    for (const [angle, length, c] of [
      [f.split ? 0.88 : -1.22, 0.18, ink],
      [-0.54, 0.26, f.paint]
    ] as const) {
      box(
        face,
        c,
        (Math.sin(angle) * length) / 2,
        (Math.cos(angle) * length) / 2,
        length / 5,
        0.021,
        length,
        0.016,
        0.005
      ).rotation.z = -angle
    }
    cyl(face, f.trim, 0, 0, 0.053, 0.038, 0.041, 'z')
  }
}

function reels(g: Group, f: Finish) {
  frame(g, f, 1.12, 0.55, iron)
  for (let i = 0; i < 3; i++) {
    const h = group(g, (i - 1) * 0.36, 0.045, 0.088)
    h.rotation.z = (f.split ? i : 1) * 0.5
    cyl(h, walnut, 0, 0, 0, 0.146, 0.094, 'z')
    for (const sign of sides) {
      const z = sign * 0.049
      cyl(h, steel, 0, 0, z, 0.16, 0.006, 'z', 32)
      ring(h, iron, 0, 0, z, 0.154, 0.005)
    }
    for (let j = 0; j < 6; j++) {
      const a = (j * tau) / 6
      cyl(h, iron, 0.091 * Math.cos(a), 0.091 * Math.sin(a), 0.054, 0.031, 0.006, 'z', 12)
    }
    cyl(h, i === 1 ? f.trim : f.paint, 0, 0, 0.065, 0.043, 0.029, 'z')
    cyl(h, iron, 0, 0, 0.08, 0.011, 0.007, 'z')
    box(g, paper, (i - 1) * 0.36, -0.194, 0.043, 0.26, 0.054, 0.01)
    for (let j = 0; j < i + 1; j++) box(g, f.paint, (i - 1) * 0.36 - 0.1 + j * 0.02, -0.194, 0.05, 0.012, 0.037, 0.005)
  }
}

function pans(g: Group, f: Finish) {
  box(g, walnut, 0, 0.23, 0, 1.05, 0.081, 0.052, 0.008)
  cyl(g, f.trim, 0, 0.23, 0.081, 0.013, 1.024, 'x')
  for (const s of sides) cyl(g, f.trim, s * 0.477, 0.23, 0.044, 0.018, 0.094, 'z')
  for (let i = 0; i < 3; i++) {
    const p = group(g, (i - 1) * 0.327, 0.23, 0.115)
    const r = f.split ? 0.107 + i * 0.023 : i === 1 ? 0.155 : 0.132
    const y = -0.172 - r
    ring(p, steel, 0, 0, -0.012, 0.034, 0.006).rotation.y = Math.PI * 0.5
    box(p, f.paint, 0, -0.113, 0, 0.031, 0.204, 0.021, 0.006)
    cyl(p, '#b66337', 0, y, 0, r, 0.066, 'z', 32)
    ring(p, '#f6bb7b', 0, y, 0.034, r - 0.009, 0.011)
    cyl(p, '#cf8245', 0, y, 0.034, r * 0.77, 0.01, 'z', 32)
    ring(p, '#9d4c2f', 0, y, 0.04, r * 0.53, 0.004)
  }
}

function bowls(g: Group, f: Finish) {
  box(g, oak, 0, -0.15, 0.125, 1.09, 0.05, 0.28, 0.01)
  box(g, f.paint, 0, -0.15, 0.268, 1.05, 0.028, 0.008)
  for (const sign of sides) {
    box(g, walnut, sign * 0.41, -0.238, 0, 0.041, 0.19, 0.044)
    box(g, walnut, sign * 0.41, -0.245, 0.099, 0.034, 0.036, 0.26).rotation.x = -0.69
  }
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.252
    const n = f.split ? i + 1 : 2 + (i % 2)
    for (let j = 0; j < n; j++) {
      const y = -0.059 + j * 0.037
      taper(g, j % 2 ? f.paint : paper, x, y, 0.14, 0.115, 0.058, 0.132)
      ring(g, j % 2 ? paper : f.paint, x, y + 0.063, 0.14, 0.112, 0.006).rotation.x = Math.PI / 2
    }
    cyl(g, '#c3ac84', x, 0.008 + (n - 1) * 0.037, 0.14, 0.094, 0.002)
  }
}

function wheel(g: Group, f: Finish) {
  cyl(g, walnut, 0, 0, 0, 0.068, 0.125, 'z')
  const w = group(g, 0, 0, 0.1)
  ring(w, iron, 0, 0, 0, 0.366, 0.028)
  ring(w, f.trim, 0, 0, 0.007, 0.342, 0.009)
  ring(w, f.paint, 0, 0, 0.024, 0.36, 0.005)
  const count = f.split ? 10 : 20
  for (let i = 0; i < count; i++) {
    const a = (-i * tau) / count
    box(
      w,
      i % 2 ? steel : f.trim,
      0.165 * Math.sin(a),
      0.165 * Math.cos(a),
      0,
      f.split ? 0.02 : 0.005,
      0.339,
      0.005
    ).rotation.z = -a
  }
  cyl(w, f.paint, 0, 0, 0, 0.046, 0.138, 'z')
  cyl(w, steel, 0, 0, 0.077, 0.017, 0.02, 'z', 8)
}

function tools(g: Group, f: Finish, lathe = false) {
  frame(g, f, 0.84, 0.46, oak)
  box(g, walnut, 0, -0.003, 0.103, 0.8, 0.068, 0.085, 0.009)
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * 0.128
    const h = f.split ? 0.108 + i * 0.02 : 0.166 + 0.037 * (i % 2)
    if (lathe) {
      cyl(g, i % 2 ? walnut : f.paint, x, -0.11, 0.077, 0.023, 0.149)
      taper(g, f.trim, x, -0.044, 0.077, 0.021, 0.031, 0.047)
      box(g, steel, x, h / 2, 0.077, 0.013 + i * 0.004, h, 0.014)
    } else {
      box(g, i % 2 ? steel : f.trim, x, (h - 0.154) / 2, 0.077, 0.027, h + 0.154, 0.02, 0.005)
      box(g, f.paint, x, -0.118, 0.077, 0.042, 0.118, 0.031, 0.008)
      ring(g, i % 2 ? steel : f.trim, x, h - 0.011, 0.077, 0.031, 0.011)
    }
  }
}
function birdhouse(g: Group, f: Finish) {
  // Plank the gable up to the underside of the pitched roof.
  for (let i = -5; i <= 5; i++) {
    const rise = 0.09 - 0.014 * Math.abs(i)
    box(g, walnut, 0.037 * i, 0.246 + rise / 2, 0, 0.037, rise, 0.401)
  }
  box(g, oak, 0, 0, 0, 0.47, 0.51, 0.42, 0.011)
  for (let i = 0; i < 6; i++) box(g, i % 2 ? honey : '#bb7f4f', (i - 2.5) * 0.075, 0, 0.211, 0.073, 0.485, 0.013)
  cyl(g, iron, 0, 0.055, 0.226, 0.093, 0.016, 'z')
  ring(g, walnut, 0, 0.055, 0.236, 0.093, 0.008)
  cyl(g, walnut, 0, -0.105, 0.292, 0.016, 0.19, 'z')
  for (const s of sides) box(g, f.paint, s * 0.148, 0.305, 0, 0.335, 0.054, 0.54, 0.01).rotation.z = -s * 0.36
  box(g, f.trim, 0, -0.251, 0.057, 0.5, 0.041, 0.53)
  if (f.split) box(g, f.trim, 0, 0.356, 0, 0.05, 0.032, 0.552)
}

function vinyl(g: Group, f: Finish) {
  frame(g, f, 1.12, 0.53, walnut)
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.359
    box(g, [f.paint, terracotta, honey][i], x, -0.024, 0.056, 0.34, 0.34, 0.02)
    const h = group(g, x, 0.033, 0.081)
    cyl(h, iron, 0, 0, 0, 0.154, 0.011, 'z', 36)
    for (let j = 1; j < 5; j++) ring(h, '#53525e', 0, 0, 0.005, 0.068 + j * 0.018, 0.0018)
    cyl(h, i === 1 ? paper : f.trim, 0, 0, 0.009, 0.054, 0.006, 'z')
    cyl(h, iron, 0, 0, 0.015, 0.008, 0.012, 'z')
    lamp(g, f.split && i !== 1 ? '#da7547' : f.light, x, -0.229, 0.048, 0.011)
  }
}
function headphones(g: Group, f: Finish) {
  box(g, walnut, 0, 0.15, 0, 0.72, 0.075, 0.059)
  for (const s of sides) {
    const x = s * 0.18
    cyl(g, f.trim, x, 0.133, 0.088, 0.036, 0.169, 'z')
    wire(
      g,
      iron,
      0.024,
      [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].map((a) => [
        x + 0.136 * Math.sin(a * 2),
        0.17 * Math.cos(a * 2),
        0.111
      ])
    )
    for (const t of sides) {
      cyl(g, s === 1 && f.split ? gold : f.paint, x + t * 0.127, -0.099, 0.111, 0.069, 0.053, 'x')
      cyl(g, iron, x + t * 0.087, -0.099, 0.111, 0.068, 0.031, 'x')
    }
    wire(g, iron, 0.006, [
      [x + 0.132, -0.141, 0.11],
      [x + 0.114, -0.318, 0.14],
      [x, -0.374, 0.111],
      [x - 0.12, 0.126, 0.06],
      [x, 0.15, 0.06]
    ])
  }
}

function bell(g: Group, f: Finish) {
  box(g, walnut, 0, 0.143, -0.024, 0.073, 0.319, 0.096)
  box(g, oak, 0, 0.302, 0, 0.65, 0.092, 0.126, 0.009)
  for (const s of sides) {
    const h = group(g, s * 0.11, 0.143, 0)
    h.rotation.z = -s * 0.66
    box(h, walnut, 0, 0, 0, 0.066, 0.411, 0.078)
  }
  const b = group(g, 0, 0, 0.206)
  cyl(g, iron, 0, 0.302, 0.1, 0.025, 0.27, 'z')
  ring(b, f.trim, 0, 0.233, 0, 0.058, 0.016)
  taper(b, f.trim, 0, 0.053, 0, 0.069, 0.178, 0.282)
  taper(b, f.trim, 0, -0.113, 0, 0.173, 0.224, 0.064)
  ring(b, walnut, 0, -0.112, 0, 0.199, 0.007).rotation.x = Math.PI / 2
  ring(b, f.trim, 0, -0.141, 0, 0.223, 0.014).rotation.x = Math.PI / 2
  cyl(b, iron, 0, -0.161, 0, 0.02, 0.154)
  cyl(b, f.paint, 0, -0.243, 0, 0.041, 0.058)
  wire(b, honey, 0.011, [
    [0, -0.27, 0],
    [0.018, -0.34, 0.017],
    [f.split ? 0.142 : -0.07, -0.5, 0.045]
  ])
}

function lantern(g: Group, f: Finish) {
  const base = f.split ? 0.144 : 0.168
  taper(g, iron, 0, 0.219, 0, 0.067, base + 0.05, 0.112)
  cyl(g, f.trim, 0, 0.302, 0, 0.042, 0.072)
  ring(g, iron, 0, 0.38, 0, 0.071, 0.009)
  cyl(g, iron, 0, -0.197, 0, base + 0.022, 0.067)
  cyl(g, f.trim, 0, -0.172, 0, base + 0.024, 0.012)
  for (let i = 0; i < 6; i++) {
    const a = (i * tau) / 6
    cyl(g, iron, base * Math.sin(a), 0, base * Math.cos(a), 0.01, 0.366)
  }
  lamp(g, f.light, 0, 0.018, 0, 0.121).scale.y = 1.39
  ring(g, f.paint, 0, -0.066, 0, base, 0.01).rotation.x = Math.PI / 2
}

function snowGauge(g: Group, f: Finish) {
  box(g, iron, 0, 0, 0, 0.238, 1.64, 0.09, 0.012)
  for (let i = 0; i < 16; i++) {
    const y = (i - 7.5) * 0.099
    box(g, i % 2 ? paper : f.paint, 0, y, 0.045, 0.22, 0.099, 0.024)
    box(g, i % 2 ? iron : paper, 0.057, y, 0.06, 0.092, 0.009, 0.014)
  }
  box(g, f.trim, 0, f.split ? 0.29 : 0.1, 0.083, 0.344, 0.072, 0.048)
  box(g, paper, 0, 0.824, 0, 0.289, 0.031, 0.168)
}
function nursery(g: Group, f: Finish) {
  box(g, iron, 0, -0.206, 0, 0.968, 0.172, 0.247, 0.015)
  luminous(g, f.light, 0, -0.202, 0.125, 0.899, 0.016, 0.01)
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 0.171
    const h = f.split ? 0.112 + i * 0.046 : 0.201 + 0.066 * (i % 2)
    taper(g, f.paint, x, -0.108, 0, 0.078, 0.065, 0.082)
    cyl(g, walnut, x, -0.064, 0, 0.069, 0.006)
    cyl(g, patina, x, h / 2 - 0.067, 0, 0.007, h)
    for (let j = 0; j < 4; j++) {
      const s = (j % 2) * 2 - 1
      const leaf = taper(g, j % 2 ? '#78a63d' : '#aecb56', x + s * 0.033, (h * j) / 5 + 0.017, 0, 0.017, 0.034, 0.116)
      leaf.rotation.z = -s * 0.72
      leaf.scale.z = 0.27
    }
  }
  for (const s of sides) cyl(g, steel, s * 0.458, 0.091, -0.087, 0.014, 0.616)
  box(g, iron, 0, 0.388, 0, 0.959, 0.048, 0.201, 0.012)
  luminous(g, f.light, 0, 0.36, 0, 0.882, 0.014, 0.168)
}
function lights(g: Group, f: Finish) {
  for (const s of sides) cyl(g, iron, 0, s * 0.053, 0, 0.017, 1.4, 'x')
  for (let j = 0; j < 14; j++)
    box(g, steel, (j - 6.5) * 0.098, 0, 0, 0.012, 0.139, 0.012).rotation.z = j % 2 ? 0.71 : -0.71
  for (let j = 0; j < 4; j++) {
    const x = (j - 1.5) * 0.367
    const lampBody = group(g, x, -0.201, 0)
    lampBody.rotation.x = -0.322
    lampBody.rotation.y = x * 0.44
    box(g, f.trim, x, -0.088, 0, 0.047, 0.198, 0.047)
    cyl(lampBody, iron, 0, 0, 0, 0.119, 0.278, 'z')
    for (const z of [-0.093, 0.075, 0.113]) ring(lampBody, z > 0 ? f.paint : steel, 0, 0, z, 0.12, 0.01)
    lamp(lampBody, j % 2 ? f.light : '#fff5c1', 0, 0, 0.141, 0.102).scale.z = 0.24
    for (const s of sides) box(lampBody, iron, s * 0.143, 0, 0.204, 0.008, 0.186, 0.129).rotation.y = 0.401 * s
  }
}
function cymbal(g: Group, f: Finish) {
  cyl(g, steel, 0, -0.077, 0, 0.014, 0.404)
  for (const s of sides) {
    const disc = group(g, 0, s * 0.096, 0)
    disc.rotation.z = s * 0.059
    taper(disc, f.trim, 0, 0.012, 0, 0.078, 0.318, 0.056)
    taper(disc, f.trim, 0, 0.058, 0, 0.027, 0.078, 0.036)
    for (let i = 0; i < 3; i++)
      ring(disc, '#c69941', 0, 0.005 + i * 0.006, 0, 0.242 - i * 0.026, 0.0018).rotation.x = Math.PI / 2
  }
  cyl(g, iron, 0, 0.182, 0, 0.025, 0.037)
  cyl(g, steel, 0, 0.202, 0, 0.009, 0.061, 'x')
  if (f.split)
    wire(g, steel, 0.01, [
      [0, -0.189, 0],
      [0.237, -0.155, 0],
      [0.31, 0.028, 0]
    ])
}
function signalTower(g: Group, f: Finish) {
  for (let j = 0; j < 4; j++) {
    const y = (j - 1.5) * 0.162
    cyl(g, iron, 0, y - 0.078, 0, 0.133, 0.029)
    const c = [patina, gold, terracotta, blue][j]
    cyl(g, c, 0, y, 0, 0.128, 0.129)
    if (j === (f.split ? 2 : 0)) lamp(g, f.light, 0, y, 0, 0.133).scale.y = 0.58
    for (let i = -2; i < 3; i++) ring(g, c, 0, y + i * 0.022, 0, 0.129, 0.004).rotation.x = Math.PI / 2
  }
  taper(g, iron, 0, 0.352, 0, 0.028, 0.147, 0.065)
}

function card(g: Group, f: Finish) {
  frame(g, f, 1.42, 0.65, iron)
  box(g, paper, 0, 0, 0.049, 1.345, 0.529, 0.015)
  for (let i = 0; i < 36; i++) {
    for (let j = 0; j < 2; j++) {
      const row = ((i * 17 + 3 * j + Math.floor(i / 3)) * (f.split ? 5 : 7)) % 11
      box(g, j === 0 ? blue : f.paint, (i - 17.5) * 0.036, (row - 5) * 0.042, 0.063, 0.022, 0.034, 0.005)
    }
  }
  box(g, f.trim, 0, 0.271, 0.052, 1.349, 0.008, 0.017)
}

function switches(g: Group, f: Finish) {
  frame(g, f, 1.407, 0.647, blue)
  for (let i = 0; i < 12; i++) {
    const x = (i - 5.5) * 0.11
    const on = f.split ? i % 3 === 1 : i % 4 > 1
    lamp(g, on ? f.light : '#ad532b', x, 0.195, 0.058, 0.029)
    cyl(g, steel, x, -0.069, 0.05, 0.034, 0.031, 'z', 10)
    cyl(g, iron, x, -0.069, 0.081, 0.012, 0.148, 'z').rotation.x = on ? -0.49 : 0.49
    cyl(g, i % 4 < 2 ? paper : f.paint, x, -0.069 + (on ? 0.041 : -0.041), 0.145, 0.019, 0.047, 'z')
    box(g, paper, x, -0.229, 0.047, 0.079, 0.017, 0.012)
  }
}
function cassettes(g: Group, f: Finish) {
  frame(g, f, 1.097, 0.722, oak)
  for (let i = 0; i < 4; i++) {
    const c = group(g, i % 2 ? 0.265 : -0.265, i > 1 ? 0.163 : -0.163, 0.049)
    box(c, iron, 0, 0, 0, 0.487, 0.296, 0.049, 0.019)
    box(c, i % 3 ? paper : f.paint, 0, 0.023, 0.026, 0.43, 0.192, 0.008, 0.004)
    box(c, f.trim, 0, 0.075, 0.034, 0.412, 0.011, 0.009)
    box(c, blue, 0, 0.005, 0.036, 0.304, 0.093, 0.009, 0.004)
    for (const x of [-0.098, 0.098]) {
      ring(c, steel, x, 0.005, 0.041, 0.029, 0.007)
      cyl(c, iron, x, 0.005, 0.042, 0.022, 0.007, 'z', 8)
    }
  }
}

function pixels(g: Group, f: Finish) {
  frame(g, f, 1.026, 0.86, iron)
  const sprite = f.split
    ? ['   xx   ', '   xx   ', '  xxxx  ', '  xxxx  ', ' xxxxxx ', ' x xx x ', '   xx   ']
    : ['        ', ' xx  xx ', 'xxxxxxxx', 'xxxxxxxx', ' xxxxxx ', '  xxxx  ', '   xx   ']
  sprite.forEach((row, j) =>
    [...row].forEach((cell, i) => {
      const x = (i - 3.5) * 0.117,
        y = (3 - j) * 0.114
      box(g, cell === 'x' ? (j % 3 ? f.paint : f.trim) : blue, x, y, 0.062, 0.11, 0.107, 0.047)
      if (cell === 'x') luminous(g, f.light, x, y + 0.035, 0.088, 0.089, 0.011, 0.006)
    })
  )
}

function keys(g: Group, f: Finish) {
  frame(g, f, 1.216, 0.63, iron)
  for (let i = 0; i < 14; i++) {
    const x = (i - 6.5) * 0.08
    box(g, paper, x, -0.078, 0.068, 0.076, 0.336, 0.044, 0.006)
    if (i % 7 !== 2 && i % 7 !== 6) box(g, iron, x + 0.04, -0.003, 0.101, 0.047, 0.205, 0.048, 0.005)
    if (i < 6) cyl(g, i % 2 ? steel : f.paint, x, 0.19, 0.089, 0.028, 0.086, 'z')
    if (i >= 8) box(g, i % 2 ? f.trim : f.paint, x, 0.191, 0.076, 0.056, 0.032, 0.033)
  }
}

function network(g: Group, f: Finish) {
  frame(g, f, 1.52, 0.801, blue)
  for (let i = 0; i < 9; i++) {
    const a = (i * tau) / 9
    const x = 0.63 * Math.sin(a),
      y = 0.315 * Math.cos(a)
    wire(g, i % 2 ? f.trim : steel, 0.006, [
      [0, 0, 0.071],
      [0.28 * x, 0.69 * y, 0.077],
      [x, y, 0.068]
    ])
    cyl(g, steel, x, y, 0.069, 0.044, 0.042, 'z')
    lamp(g, i % 3 ? paper : f.light, x, y, 0.095, 0.029)
  }
  ring(g, f.trim, 0, 0, 0.09, 0.079, 0.011)
  cyl(g, f.paint, 0, 0, 0.081, 0.061, 0.051, 'z')
}
function floppies(g: Group, f: Finish) {
  frame(g, f, 1.17, 0.808, walnut)
  for (let j = 0; j < 6; j++) {
    const h = group(g, ((j % 3) - 1) * 0.37, (j > 2 ? 1 : -1) * 0.186, 0.074)
    box(h, [iron, f.paint, steel, blue, terracotta, f.trim][j], 0, 0, 0, 0.333, 0.344, 0.037, 0.012)
    box(h, steel, 0.013, 0.112, 0.019, 0.214, 0.108, 0.008)
    box(h, iron, 0.068, 0.111, 0.023, 0.036, 0.092, 0.007)
    box(h, paper, 0, -0.08, 0.019, 0.262, 0.153, 0.01)
    for (let i = 0; i < 3; i++) box(h, i === 2 ? f.paint : steel, 0, -0.069 - 0.033 * i, 0.025, 0.23, 0.007, 0.004)
    box(h, walnut, -0.147, -0.137, 0.022, 0.018, 0.022, 0.008)
  }
}

function mail(g: Group, f: Finish) {
  frame(g, f, 1.188, 0.737, walnut)
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      const x = (col - 1.5) * 0.287
      const y = (row - 1) * 0.234
      box(g, oak, x, y - 0.109, 0.127, 0.287, 0.027, 0.196)
      box(g, oak, x - 0.137, y, 0.123, 0.019, 0.214, 0.191)
      const letter = group(g, x + 0.007, y - 0.012, 0.102)
      letter.rotation.x = -0.417
      box(letter, paper, 0, 0, 0, 0.219, 0.144, 0.012)
      wire(letter, oak, 0.0018, [
        [-0.108, 0.063, 0.009],
        [0, -0.005, 0.009],
        [0.108, 0.063, 0.009]
      ])
      cyl(letter, row === 1 && f.split ? gold : f.paint, 0, -0.011, 0.011, 0.016, 0.008, 'z', 8)
      box(g, f.trim, x, y - 0.081, 0.221, 0.258, 0.037, 0.009)
    }
  }
  box(g, oak, 0.571, 0, 0.123, 0.02, 0.689, 0.191)
}

function lifebuoy(g: Group, f: Finish) {
  const c = f.split ? '#eb5526' : '#ff8138'
  ring(g, c, 0, 0, 0.094, 0.278, 0.084)
  ring(g, paper, 0, 0, 0.094, 0.391, 0.012)
  for (let i = 0; i < 4; i++) {
    const a = (i * tau) / 4 + 0.688
    const mark = group(g, Math.sin(a) * 0.278, Math.cos(a) * 0.278, 0.094)
    mark.rotation.z = -a
    cyl(mark, paper, 0, 0, 0, 0.087, 0.108, 'x')
    box(mark, f.paint, 0, 0.096, 0, 0.043, 0.057, 0.051, 0.005)
  }
  box(g, oak, 0, 0.301, -0.031, 0.548, 0.077, 0.062)
  for (const x of [-0.144, 0.144]) cyl(g, steel, x, 0.27, 0.013, 0.013, 0.144, 'z')
}

function flags(g: Group, f: Finish) {
  cyl(g, iron, 0, 0, 0, 0.014, 1.319)
  for (const s of sides) {
    const h = group(g, 0.311, s * 0.326, 0)
    box(h, f.paint, 0, 0, 0, 0.61, 0.43, 0.025)
    for (const t of sides) box(h, paper, 0, 0, t * 0.015, 0.094, 0.43, 0.009)
    if (s > 0) box(h, paper, 0, 0, 0.015, 0.609, 0.101, 0.009)
    else box(h, f.trim, 0, 0, 0.025, 0.609, 0.101, 0.009)
  }
}

function weather(g: Group, f: Finish) {
  const d = group(g, 0, -0.17, 0)
  d.scale.setScalar(0.73)
  clockFace(d, f)
  cyl(g, steel, 0, 0.303, 0, 0.016, 0.488)
  cyl(g, f.trim, 0, 0.497, 0, 0.046, 0.091)
  for (let i = 0; i < 3; i++) {
    const arm = group(g, 0, 0.486, 0)
    arm.rotation.y = (i * tau) / 3 + 0.45
    cyl(arm, steel, 0.154, 0, 0, 0.009, 0.323, 'x', 8)
    taper(arm, f.paint, 0.348, 0, 0, 0.018, 0.103, 0.09).rotation.x = Math.PI / 2
    cyl(arm, iron, 0.348, 0, -0.046, 0.088, 0.008, 'z')
  }
}

function basket(g: Group, f: Finish) {
  taper(g, oak, 0, -0.09, 0, 0.344, 0.239, 0.361)
  for (let i = 0; i < 8; i++)
    ring(g, i % 2 ? '#b37040' : honey, 0, -0.249 + i * 0.044, 0, 0.245 + i * 0.013, 0.018).rotation.x = Math.PI / 2
  for (let i = 0; i < 21; i++) {
    const h = group(g)
    h.rotation.y = (i * tau) / 21
    box(h, i % 3 ? oak : walnut, 0, -0.087, 0.304, 0.023, 0.365, 0.018).rotation.x = 0.298
  }
  wire(
    g,
    f.paint,
    0.021,
    [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].map((a) => [
      0.339 * Math.sin((a * Math.PI) / 2),
      0.091 + 0.276 * Math.cos((a * Math.PI) / 2),
      0
    ])
  )
  for (let i = 0; i < 11; i++) {
    const h = group(
      g,
      i < 8 ? 0.247 * Math.cos((i * tau) / 8) : 0.12 * Math.cos((i * tau) / 3),
      i < 8 ? 0.13 : 0.18,
      i < 8 ? 0.247 * Math.sin((i * tau) / 8) : 0.12 * Math.sin((i * tau) / 3)
    )
    h.rotation.z = Math.cos(i * 35) * 0.351
    taper(h, i % 2 ? '#d9a545' : '#aab454', 0, 0.019, 0, 0.031, 0.072, 0.139)
    taper(h, i % 2 ? '#c88d2e' : '#9ea746', 0, -0.071, 0, 0.072, 0.042, 0.057)
    cyl(h, walnut, 0, 0.105, 0, 0.008, 0.052, 'y', 6)
  }
}
function vane(g: Group, f: Finish) {
  cyl(g, iron, 0, 0, 0, 0.021, 0.585)
  cyl(g, f.trim, 0, 0.137, 0, 0.018, 1.036, 'x')
  taper(g, f.trim, 0.536, 0.137, 0, 0, 0.108, 0.225).rotation.z = -Math.PI * 0.5
  box(g, f.paint, -0.397, 0.137, 0, 0.225, 0.202, 0.039)
  for (const side of sides) box(g, gold, -0.397, 0.137 + side * 0.079, 0.021, 0.199, 0.024, 0.007)
  ring(g, f.trim, 0, -0.087, 0, 0.301, 0.012).rotation.x = Math.PI / 2
  for (const rot of [0, Math.PI * 0.5]) box(g, iron, 0, -0.091, 0, 0.71, 0.018, 0.018).rotation.y = rot
  taper(g, f.paint, 0, 0.298, 0, 0.037, 0.067, 0.081)
}

function rosette(g: Group, f: Finish) {
  box(g, walnut, 0, -0.38, -0.06, 0.055, 1.52, 0.045)
  cyl(g, walnut, 0, 0, 0, 0.359, 0.097, 'z', 48)
  ring(g, oak, 0, 0, 0.054, 0.328, 0.032)
  ring(g, honey, 0, 0, 0.076, 0.321, 0.009)
  const n = f.split ? 6 : 9
  for (let i = 0; i < n; i++) {
    const p = group(g, 0, 0, 0.056)
    p.rotation.z = (i * tau) / n
    for (const side of sides)
      taper(p, side === 1 ? honey : oak, 0, 0.163 + side * 0.059, 0, 0.005, 0.061, 0.127).rotation.z =
        side === 1 ? 0 : Math.PI
  }
  cyl(g, f.paint, 0, 0, 0.073, 0.083, 0.049, 'z')
  cyl(g, f.trim, 0, 0, 0.102, 0.054, 0.014, 'z')
}

function slate(g: Group, f: Finish) {
  frame(g, f, 0.977, 0.566, iron)
  for (const s of [0, 1]) {
    const h = group(g, -0.48, 0.224 + 0.118 * s, 0.074)
    h.rotation.z = s * (f.split ? 0.18 : 0.32)
    box(h, iron, 0.477, 0, 0, 0.983, 0.112, 0.033)
    for (let i = 0; i < 9; i++)
      box(h, paper, 0.052 + i * 0.106, 0, 0.02, 0.052, 0.12, 0.011).rotation.z = s ? 0.45 : -0.45
  }
  cyl(g, f.trim, -0.432, 0.282, 0.116, 0.056, 0.038, 'z')
  for (const y of [0.113, -0.012, -0.132]) box(g, paper, 0, y, 0.055, 0.91, 0.008, 0.008)
  for (const x of [-0.144, 0.168]) box(g, paper, x, -0.012, 0.055, 0.009, 0.244, 0.008)
  for (let i = 0; i < (f.split ? 5 : 3); i++)
    box(g, f.light, -0.384 + 0.036 * i, 0.053, 0.059, 0.012, 0.081, 0.007).rotation.z = -0.103
}

const clock: Maker = (g, f) => clockFace(g, f)
const workshopSites: Record<JourneyScene['id'], readonly [Site, Site]> = {
  retrofutura: [
    [reels, 2.02, 1.78, -0.7, -0.67, 0.78, 'legs'],
    [clock, -1.01, 1.69, -1.328, 0.29, 0.69, 'mast']
  ],
  kitchen: [
    [pans, 0.038, 1.799, -2.242, 0, 0.858, 'wall'],
    [bowls, 1.06, 2.245, -2.239, 0, 0.823, 'wall']
  ],
  workshop: [
    [wheel, 0.777, 1.74, -3.136, 0, 1.071, 'wall'],
    [tools, -0.408, 1.718, -3.138, 0, 0.95, 'wall']
  ],
  observatory: [
    [(g, f) => clockFace(g, f, 'star'), 1.459, 2.242, -2.535, -0.376, 0.902, 'mast'],
    [birdhouse, 0.26, 1.627, -3.741, -0.143, 0.808, 'mast']
  ],
  'record-shop': [
    [vinyl, 0.83, 1.25, -2.97, -0.154, 0.886, 'legs'],
    [headphones, -0.429, 1.419, -2.944, 0, 0.99, 'mast']
  ],
  'old-gate': [
    [(g, f) => clockFace(g, f, 'compass'), 2.149, 1.422, -3.224, -0.47, 1.18, 'mast'],
    [bell, -1.795, 1.871, -3.18, 0.255, 1.056, 'mast']
  ],
  'northern-lights': [
    [
      (g, f) => {
        cyl(g, iron, 0, 0.21, 0, 0.029, 0.48)
        box(g, oak, 0, 0.448, 0, 1.119, 0.072, 0.068)
        for (const sign of sides) lantern(group(g, sign * 0.366, 0, 0), f)
      },
      0.925,
      1.266,
      -2.415,
      -0.119,
      0.971,
      'mast'
    ],
    [snowGauge, -1.021, 0.896, -2.422, 0.141, 1, 'mast']
  ],
  'star-deck': [
    [(g, f) => clockFace(g, f, 'sun'), 1.85, 1.701, -1.974, -0.33, 0.811, 'mast'],
    [nursery, -1.723, 1.68, -1.827, 0.321, 0.87, 'mast']
  ],
  'concert-stage': [
    [lights, 1.15, 2.443, -2.802, -0.216, 1.062, 'mast'],
    [cymbal, -1.236, 1.567, -2.732, 0.092, 1.39, 'mast']
  ],
  'datacenter-1970s': [
    [signalTower, 1.171, 1.583, -1.755, -0.056, 0.94, 'mast'],
    [reels, -0.46, 1.437, -1.888, 0, 0.728, 'legs']
  ],
  'museum-1960s': [
    [card, -0.221, 2.253, -4.747, 0, 0.947, 'wall'],
    [clock, 2.297, 1.635, -4.75, 0, 0.924, 'wall']
  ],
  'museum-1970s': [
    [switches, 1.607, 1.655, -4.761, 0, 0.911, 'wall'],
    [cassettes, -0.266, 2.448, -4.756, 0, 0.916, 'wall']
  ],
  'museum-1980s': [
    [pixels, 1.636, 1.545, -4.764, 0, 0.861, 'wall'],
    [keys, -0.093, 1.683, -4.756, 0, 1.096, 'wall']
  ],
  'museum-1990s': [
    [network, 1.61, 1.636, -4.756, 0, 0.825, 'wall'],
    [floppies, -0.273, 2.434, -4.758, 0, 0.871, 'wall']
  ],
  'cinder-gate': [
    [mail, 1.441, 1.126, -1.931, -0.255, 0.875, 'legs'],
    [bell, -0.624, 1.496, -1.806, 0.121, 1.005, 'mast']
  ],
  tidewatch: [
    [lifebuoy, -0.057, 1.126, -1.368, -0.117, 0.812, 'mast'],
    [flags, -1.085, 1.552, -1.88, 0.101, 0.692, 'mast']
  ],
  'aurora-post': [
    [weather, 0.91, 1.537, -2.656, -0.067, 1.059, 'mast'],
    [lantern, -1.288, 1.177, -2.741, 0.192, 1.205, 'mast']
  ],
  'storm-orchard': [
    [basket, 0.48, 1.05, -4.128, -0.22, 1.042, 'bench'],
    [vane, 2.389, 2.941, 1.17, -0.436, 1.042, 'mast']
  ],
  'star-ferry': [
    [lights, 3.128, 2.263, -1.768, -0.277, 0.881, 'mast'],
    [clock, -0.428, 1.802, -1.786, 0.272, 0.941, 'mast']
  ],
  'gaussian-workshop': [
    [(g, f) => tools(g, f, true), -0.832, 1.524, -2.098, 0, 0.717, 'legs'],
    [rosette, 1.166, 1.901, -2.343, 0, 0.879, 'wall']
  ],
  none: [
    [lights, 1.572, 2.238, -3.748, 0, 0.991, 'mast'],
    [slate, -1.083, 1.489, -3.717, 0.075, 1.18, 'legs']
  ]
}

function install(root: Group, site: Site, f: Finish, scene: JourneyScene) {
  const [build, x, y, z, yaw, scale, base] = site
  root.position.set(x, scene.floorHeight?.(x, z) ?? 0, z)
  root.rotation.y = yaw
  const model = group(root, 0, y, 0)
  model.scale.setScalar(scale)
  build(model, f)
  if (base === 'wall') {
    const offset = build === pans ? 0.23 : build === bowls ? -0.15 : 0
    for (const sign of build === wheel ? [0] : sides)
      cyl(root, iron, sign * 0.182 * scale, y + offset * scale, -0.071, 0.021, 0.144, 'z', 10)
  } else if (base === 'bench') {
    const up = y - 0.272 * scale
    cyl(root, walnut, 0, up / 2, 0, 0.068, up)
    cyl(root, oak, 0, up - 0.03, 0, 0.357, 0.06)
    cyl(root, f.trim, 0, up - 0.051, 0, 0.36, 0.013)
  } else {
    // Put the clamp on the hanger or tray, leaving the display opening clear.
    const clamp = build === lifebuoy ? 0.301 : build === headphones ? 0.15 : build === nursery ? -0.206 : 0
    const top = y + clamp * scale
    for (const i of base === 'legs' ? sides : [0]) {
      const offset = i * 0.334 * scale
      const r = base === 'legs' ? 0.025 : 0.038
      cyl(root, iron, offset, top / 2, -0.075, r, top + 0.016)
      cyl(root, f.trim, offset, 0.115, -0.075, r + 0.007, 0.032)
      cyl(root, f.trim, offset, top - 0.175, -0.075, r + 0.007, 0.067)
      cyl(root, iron, offset, 0.019, -0.075, r * 2.565, 0.038)
      cyl(root, iron, offset, top, -0.028, r, 0.121, 'z')
    }
  }
  // Batch each independent asset. The geometry holds its own vertex colours.
  assemble(root)
  for (const child of [...root.children]) {
    if (child instanceof Group) root.remove(child)
    if (child instanceof Mesh) {
      child.castShadow = true
      child.receiveShadow = true
      if (child.material instanceof MeshStandardMaterial) {
        child.material.color.set(
          scene.id.startsWith('museum-') ||
            ['retrofutura', 'concert-stage', 'star-deck', 'kitchen', 'none'].includes(scene.id)
            ? '#cecece'
            : '#ffffff'
        )
        child.material.roughness = 0.483
        child.material.metalness = 0.213
      }
    }
  }
}

/** Slot two belongs to the away site. No room or shared scene data is mutated. */
export function homeWorks(scene: JourneyScene, finishes: readonly number[]): Group {
  const root = new Group()
  root.name = 'home-works'
  workshopSites[scene.id].forEach((site, i) => {
    const style = finishes[i]
    if (style !== 1 && style !== 2) return
    const asset = group(root)
    asset.name = 'improvement-' + i
    asset.userData.finish = style
    install(asset, site, styles[style - 1], scene)
  })
  return root
}
