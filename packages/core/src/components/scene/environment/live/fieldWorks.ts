import * as T from 'three'
import { assemble, box, cyl, group, lamp, luminous, ring, wire } from '../museum/kit'
import type { JourneyId } from '../environmentTypes'
import type { JourneyScene } from './episodes'
import { grade, surveys } from './places'

const brass = '#edb461',
  jade = '#378f85',
  iron = '#27323b',
  cream = '#f1e0b7',
  copper = '#ae6040'
const steel = '#b7c3c9',
  mahogany = '#744831',
  red = '#ce4831'
const sides = [-1, 1]
const tau = Math.PI * 2

type Fixture = (g: T.Group, enamel: string) => void
// Heights measured above the work counter's own survey datum. The new rail
// clears the moving parts, including the print roller and the scanner lamp.
type Retrofit = [clearance: number, frame: string, build: Fixture]

function turned(g: T.Group, paint: string, profile: [number, number][], y = 0) {
  const geo = new T.LatheGeometry(
    profile.map(([r, h]) => new T.Vector2(r, h)),
    32
  )
  const part = new T.Mesh(geo, new T.MeshStandardMaterial({ color: paint }))
  part.userData.batch = 'solid'
  part.position.y = y
  g.add(part)
  return part
}

function dial(g: T.Group, paint: string, finish: boolean) {
  const r = finish ? 0.59 : 0.52
  box(g, iron, 0, 0.14, 0, 0.58, 0.28, 0.19, 0.046)
  const hub = group(g, 0, r + 0.11, 0)
  cyl(hub, paint, 0, 0, 0, r, 0.2, 'z', 48)
  cyl(hub, finish ? cream : iron, 0, 0, 0.106, r - 0.044, 0.021, 'z', 48)
  ring(hub, brass, 0, 0, 0.119, r - 0.029, 0.022)
  const ink = finish ? iron : cream
  for (let i = 0; i < 60; i++) {
    const major = i % 5 === 0
    const a = (tau * i) / 60,
      d = r - (major ? 0.129 : 0.099)
    box(
      hub,
      ink,
      Math.sin(a) * d,
      Math.cos(a) * d,
      0.121,
      major ? 0.028 : 0.012,
      major ? 0.109 : 0.05,
      0.01
    ).rotation.z = -a
  }
  const hands = group(hub, 0, 0, 0.143)
  box(hands, ink, 0, 0.127, 0, 0.032, 0.32, 0.02)
  hands.rotation.z = finish ? -0.31 : -1.18
  const needle = group(hub, 0, 0, 0.172)
  box(needle, finish ? red : brass, 0, 0.154, 0, 0.021, 0.48, 0.017)
  needle.rotation.z = finish ? 0.947 : 1.07
  cyl(hub, brass, 0, 0, 0.187, 0.06, 0.039, 'z')
  if (finish) {
    cyl(hub, steel, 0, r + 0.046, 0, 0.057, 0.11)
    cyl(hub, red, 0, r + 0.126, 0, 0.093, 0.06)
  } else {
    for (const s of sides) box(hub, paint, s * 0.617, 0, 0, 0.21, 0.136, 0.13, 0.032)
  }
}

function reel(g: T.Group, paint: string, film: boolean) {
  const r = film ? 0.61 : 0.45
  const reel = group(g, 0, r + 0.062, 0)
  box(reel, iron, 0, -r * 0.5, -0.154, 0.18, r + 0.125, 0.123, 0.031)
  cyl(reel, iron, 0, 0, -0.024, r * 0.92, 0.123, 'z', 48)
  ring(reel, film ? steel : paint, 0, 0, 0.056, r, 0.024)
  cyl(reel, film ? steel : paint, 0, 0, 0.065, r * 0.33, 0.045, 'z')
  const count = film ? 7 : 3
  for (let i = 0; i < count; i++) {
    const spoke = group(reel)
    spoke.rotation.z = (tau * i) / count
    box(spoke, film ? steel : paint, 0, r * 0.645, 0.062, r * 0.253, r * 0.68, 0.026, 0.024)
    cyl(spoke, iron, 0, r * 0.213, 0.095, 0.024, 0.016, 'z', 10)
  }
  cyl(reel, brass, 0, 0, 0.096, 0.084, 0.037, 'z')
  ring(reel, cream, 0, 0, 0.121, 0.046, 0.009)
  if (!film) {
    cyl(reel, cream, 0, 0, -0.09, r + 0.04, 0.04, 'z', 40)
    for (const side of sides) {
      cyl(reel, steel, side * 0.58, -0.32, 0, 0.071, 0.215, 'z')
      cyl(reel, brass, side * 0.58, -0.32, 0.124, 0.041, 0.046, 'z')
    }
    wire(reel, copper, 0.018, [
      [-0.28, 0.29, 0],
      [-0.64, -0.35, 0],
      [0, -0.485, 0],
      [0.64, -0.35, 0],
      [0.28, 0.29, 0]
    ])
  }
}

function leaf(g: T.Group, x: number, y: number, z: number, size: number, turn: number, paint: string) {
  const leaf = new T.Mesh(new T.SphereGeometry(1, 8, 5), new T.MeshStandardMaterial({ color: paint }))
  leaf.position.set(x, y, z)
  leaf.rotation.set(0.23, turn * 0.67, turn)
  leaf.scale.set(0.053 * size, 0.145 * size, 0.017 * size)
  leaf.userData.batch = 'solid'
  g.add(leaf)
}

function plant(g: T.Group, dry: boolean, i: number) {
  for (let j = 0; j < 7; j++) {
    const t = i * 13 + j * 2.42
    leaf(
      g,
      0.079 * Math.sin(t),
      0.103 + 0.052 * Math.sin(t * 2),
      0.064 * Math.cos(t),
      0.82 + 0.22 * Math.cos(t),
      0.82 * Math.sin(t),
      dry ? ['#819043', '#aec669', '#6b8040'][j % 3] : ['#338350', '#88bb54', '#cde373'][j % 3]
    )
  }
}

function greenhouse(g: T.Group, paint: string) {
  for (const s of sides) box(g, paint, s * 0.708, 0.664, 0, 0.063, 1.328, 0.116, 0.019)
  for (let j = 0; j < 3; j++) {
    const h = 0.08 + j * 0.425
    box(g, cream, 0, h, 0, 1.48, 0.153, 0.32, 0.04)
    for (let i = -2; i <= 2; i++) {
      const tray = group(g, i * 0.265, h + 0.083, 0)
      cyl(tray, iron, 0, 0, 0, 0.102, 0.048, 'y', 12)
      plant(tray, false, i + 5 * j)
    }
    luminous(g, '#ddfff1', 0, h + 0.36, -0.068, 1.41, 0.032, 0.065)
  }
}

function herbRack(g: T.Group, paint: string) {
  for (const s of sides) {
    cyl(g, mahogany, s * 0.767, 0.517, 0, 0.046, 1.11)
    cyl(g, brass, s * 0.767, 1.07, 0, 0.055, 0.068)
  }
  cyl(g, paint, 0, 1.008, 0, 0.049, 1.74, 'x')
  for (let i = -2; i <= 2; i++) {
    const rack = group(g, i * 0.295, 0.673 + 0.068 * Math.cos(i * 4), 0)
    ring(g, brass, i * 0.295, 0.999, 0, 0.068, 0.012).rotation.y = Math.PI / 2
    cyl(g, cream, i * 0.295, 0.823, 0, 0.012, 0.261)
    cyl(rack, mahogany, 0, 0.071, 0, 0.034, 0.221)
    cyl(rack, brass, 0, 0.108, 0, 0.049, 0.046)
    rack.rotation.z = Math.PI + 0.135 * Math.sin(i * 4.12)
    rack.scale.setScalar(1.32)
    plant(rack, true, i)
    plant(group(rack, 0, 0.117, 0), true, 3 * i + 7)
    if (i % 2)
      for (let j = 0; j < 5; j++)
        cyl(rack, i < 0 ? '#9b92c8' : '#cf5c37', j * 0.034 - 0.068, 0.302, 0, 0.021, 0.139, 'y', 6)
  }
}

function wing(g: T.Group, paint: string) {
  box(g, mahogany, 0, 0.094, 0, 1.4, 0.188, 0.177, 0.031)
  box(g, cream, 0, 0.242, 0, 0.286, 0.353, 0.15, 0.044)
  for (const s of sides) {
    const fan = group(g, s * 0.153, 0.388, 0)
    for (let i = 0; i < 6; i++) {
      const feather = group(fan, 0, -0.015 * i, 0.024 * i)
      feather.rotation.z = -(1.29 - 0.127 * i) * s
      box(feather, i % 2 ? cream : '#cea273', 0, 0.358, 0, 0.111, 0.759, 0.071, 0.033)
      box(feather, mahogany, 0, 0.414, 0.032, 0.018, 0.516, 0.014)
    }
  }
  cyl(g, paint, 0, 0.49, 0.081, 0.241, 0.205, 'z', 8)
  ring(g, brass, 0, 0.49, 0.192, 0.177, 0.02)
  cyl(g, cream, 0, 0.49, 0.195, 0.109, 0.041, 'z', 4)
}

function lantern(g: T.Group, paint: string) {
  turned(g, paint, [
    [0, 0],
    [0.353, 0],
    [0.37, 0.061],
    [0.282, 0.121],
    [0.25, 0.24],
    [0, 0.24]
  ])
  luminous(g, '#ffd58c', 0, 0.561, 0, 0.485, 0.678, 0.483)
  for (const s of sides) for (const q of sides) box(g, iron, s * 0.257, 0.553, q * 0.257, 0.042, 0.719, 0.046)
  for (const h of [0.234, 0.555, 0.891]) box(g, paint, 0, h, 0, 0.611, 0.048, 0.611, 0.016)
  turned(g, paint, [
    [0.454, 0.895],
    [0.451, 0.94],
    [0.154, 1.136],
    [0.102, 1.191],
    [0, 1.197]
  ])
  cyl(g, brass, 0, 1.18, 0, 0.091, 0.15)
  ring(g, iron, 0, 1.324, 0, 0.11, 0.019)
}

function cue(g: T.Group, paint: string) {
  box(g, iron, 0, 0.193, 0, 0.323, 0.386, 0.179, 0.04)
  box(g, paint, 0, 0.68, 0, 1.682, 0.695, 0.386, 0.068)
  for (let i = -1; i <= 1; i++) {
    const x = i * 0.519
    cyl(g, iron, x, 0.671, 0.22, 0.231, 0.136, 'z')
    ring(g, steel, x, 0.671, 0.293, 0.191, 0.012)
    const color = ['#fd5738', '#ffce6e', '#83ffc8'][i + 1]
    lamp(g, color, x, 0.671, 0.289, 0.172).scale.z = 0.35
    box(g, iron, x, 0.888, 0.313, 0.431, 0.051, 0.24, 0.017).rotation.x = 0.17
  }
  for (const side of sides) for (const y of [0.397, 0.961]) cyl(g, brass, side * 0.781, y, 0.197, 0.015, 0.027, 'z', 8)
}

function starWheel(g: T.Group, paint: string) {
  box(g, mahogany, 0, 0.152, 0, 0.259, 0.304, 0.151)
  const wheel = group(g, 0, 0.692, 0)
  cyl(wheel, '#1d365e', 0, 0, 0, 0.608, 0.082, 'z', 48)
  for (const [r, w] of [
    [0.591, 0.028],
    [0.512, 0.011],
    [0.296, 0.01]
  ])
    ring(wheel, brass, 0, 0, 0.044, r, w)
  for (let i = 0; i < 24; i++) {
    const arm = group(wheel)
    arm.rotation.z = (i * tau) / 24
    box(arm, cream, 0, 0.545, 0.05, 0.012, 0.053, 0.011)
    lamp(arm, '#fff2cf', 0, 0.163 + 0.286 * (0.5 + 0.5 * Math.cos(i * 2.073)), 0.061, i % 4 ? 0.012 : 0.028)
  }
  for (const s of sides) ring(wheel, paint, s * 0.167, 0, 0.082, 0.32, 0.017)
  cyl(wheel, brass, 0, 0, 0.091, 0.072, 0.041, 'z')
}

function loudspeaker(g: T.Group, paint: string) {
  for (const side of sides) {
    box(g, iron, side * 0.29, 0.391, -0.17, 0.095, 0.819, 0.094, 0.02)
    cyl(g, brass, side * 0.29, 0.741, -0.154, 0.097, 0.122, 'x')
  }
  const horn = group(g, 0, 0.783, 0)
  horn.rotation.x = Math.PI / 2 - 0.089
  turned(horn, paint, [
    [0, -0.329],
    [0.204, -0.329],
    [0.211, -0.183],
    [0.195, -0.16],
    [0.229, -0.021],
    [0.382, 0.103],
    [0.584, 0.217],
    [0.62, 0.235],
    [0.621, 0.274],
    [0.591, 0.29],
    [0.36, 0.156],
    [0.184, 0.03],
    [0.12, -0.15],
    [0, -0.15]
  ])
  cyl(horn, iron, 0, -0.104, 0, 0.122, 0.108)
  ring(horn, brass, 0, 0.267, 0, 0.607, 0.024).rotation.x = Math.PI / 2
  for (let i = 0; i < 5; i++)
    ring(horn, copper, 0, -0.16 + i * 0.073, 0, [0.21, 0.219, 0.248, 0.335, 0.427][i], 0.013).rotation.x = Math.PI / 2
}

function ledger(g: T.Group, paint: string) {
  box(g, mahogany, 0, 0.532, -0.126, 1.652, 1.064, 0.093, 0.016)
  box(g, paint, 0, 0.531, -0.064, 1.577, 0.985, 0.053, 0.014)
  for (const s of sides) {
    const page = group(g, s * 0.36, 0.537, 0.033)
    page.rotation.y = s * 0.097
    box(page, cream, 0, 0, 0, 0.695, 0.896, 0.097, 0.012)
    box(page, red, -0.249, 0.017, 0.051, 0.006, 0.789, 0.005)
    for (let j = 0; j < 13; j++) {
      const length = 0.243 + 0.24 * (0.5 + 0.5 * Math.sin(j * 8.5 + s))
      const y = 0.239 - j * 0.049
      box(page, '#baac91', 0, y - 0.024, 0.052, 0.62, 0.006, 0.006)
      box(page, iron, -0.22 + length / 2, y, 0.054, length, 0.009, 0.006)
    }
    box(page, iron, 0, 0.33, 0.052, 0.472, 0.043, 0.005)
    cyl(page, red, s * 0.19, -0.262, 0.068, 0.069, 0.025, 'z', 12)
  }
  cyl(g, mahogany, 0, 0.527, 0.074, 0.025, 0.989)
  for (const y of [0.112, 0.941]) ring(g, brass, 0, y, 0.074, 0.053, 0.012).rotation.x = Math.PI / 2
}

function bell(g: T.Group, paint: string) {
  for (const s of sides) {
    box(g, mahogany, s * 0.631, 0.672, 0, 0.105, 1.344, 0.123, 0.012)
    box(g, paint, s * 0.631, 0.153, 0, 0.136, 0.139, 0.146)
  }
  box(g, mahogany, 0, 1.259, 0, 1.524, 0.116, 0.146, 0.012)
  cyl(g, iron, 0, 1.113, 0, 0.046, 0.296)
  cyl(g, brass, 0, 1.044, 0, 0.148, 0.118)
  turned(g, paint, [
    [0.457, 0.36],
    [0.456, 0.432],
    [0.385, 0.47],
    [0.294, 0.642],
    [0.252, 0.883],
    [0.198, 0.962],
    [0.112, 1.004],
    [0, 1.004]
  ])
  for (const [y, r] of [
    [0.401, 0.456],
    [0.852, 0.262],
    [0.911, 0.24]
  ])
    ring(g, brass, 0, y, 0, r, 0.021).rotation.x = Math.PI / 2
  cyl(g, iron, 0, 0.457, 0, 0.025, 0.374)
  cyl(g, brass, 0, 0.235, 0, 0.071, 0.103)
}

function dish(g: T.Group, paint: string) {
  box(g, paint, 0, 0.311, -0.166, 0.168, 0.622, 0.171, 0.023)
  const bowl = group(g, 0, 0.758, -0.063)
  bowl.rotation.x = Math.PI / 2 - 0.276
  turned(bowl, cream, [
    [0, -0.196],
    [0.264, -0.151],
    [0.469, -0.062],
    [0.64, 0.095],
    [0.643, 0.133],
    [0.591, 0.112],
    [0.408, -0.056],
    [0.23, -0.13],
    [0, -0.143]
  ])
  ring(bowl, paint, 0, 0.138, 0, 0.638, 0.022).rotation.x = Math.PI / 2
  for (let i = 0; i < 3; i++) {
    const leg = group(bowl)
    leg.rotation.y = (i * tau) / 3
    box(leg, iron, 0, 0.304, 0.306, 0.022, 0.702, 0.022).rotation.x = -1.061
  }
  cyl(bowl, paint, 0, 0.496, 0, 0.096, 0.172)
  cyl(bowl, brass, 0, 0.465, 0, 0.116, 0.047)
}

function chair(g: T.Group, paint: string) {
  const chair = group(g)
  chair.rotation.y = -0.254
  for (const x of [-0.33, 0.33]) {
    box(chair, mahogany, x, 0.572, -0.242, 0.054, 1.144, 0.061, 0.016)
    box(chair, mahogany, x, 0.235, 0.213, 0.065, 0.482, 0.065, 0.015)
    box(chair, mahogany, x, 0.2, 0, 0.039, 0.042, 0.491)
  }
  box(chair, paint, 0, 0.521, 0, 0.824, 0.119, 0.583, 0.059)
  box(chair, mahogany, 0, 1.103, -0.246, 0.791, 0.145, 0.075, 0.035)
  for (let i = -2; i <= 2; i++) {
    cyl(chair, mahogany, i * 0.105, 0.803, -0.235, 0.018, 0.52)
    cyl(chair, brass, i * 0.105, 0.78, -0.235, 0.029, 0.082)
  }
  for (let i = -3; i <= 3; i++) cyl(chair, brass, i * 0.102, 0.521, 0.296, 0.014, 0.021, 'z', 8)
}

function endBoard(g: T.Group, paint: string) {
  box(g, iron, 0, 0.461, 0, 1.582, 0.922, 0.131, 0.021)
  box(g, paint, 0, 0.096, 0.071, 1.526, 0.118, 0.022)
  const stripe = group(g, -0.768, 0.899, 0)
  stripe.rotation.z = 0.11
  box(stripe, iron, 0.76, 0.087, 0, 1.573, 0.145, 0.117)
  for (let i = 0; i < 6; i++) {
    const x = 0.127 + i * 0.25
    for (const [parent, left, y] of [
      [g, -0.768, 0.812],
      [stripe, 0, 0.088]
    ] as const)
      box(parent, cream, x + left, y, 0.066, 0.118, 0.153, 0.013).rotation.z = 0.457
  }
  cyl(g, brass, -0.688, 0.94, 0.08, 0.069, 0.04, 'z')
  // Lettering cut from ivory strips. These stay legible in XR without text textures.
  for (const x of [-0.544, -0.122, 0.122, 0.272]) box(g, cream, x, 0.441, 0.08, 0.047, 0.36, 0.023)
  for (const y of [0.285, 0.441, 0.597]) box(g, cream, -0.424, y, 0.08, 0.232, 0.047, 0.023)
  box(g, cream, 0, 0.441, 0.08, 0.047, 0.387, 0.023).rotation.z = 0.639
  for (const flip of [-1, 1]) {
    box(g, cream, 0.364, 0.441 + 0.156 * flip, 0.08, 0.192, 0.047, 0.023)
    box(g, cream, 0.5, 0.441 + 0.124 * flip, 0.08, 0.137, 0.047, 0.023).rotation.z = -flip * 0.627
  }
  box(g, cream, 0.549, 0.441, 0.08, 0.047, 0.184, 0.023)
}

function letterbox(g: T.Group, paint: string) {
  box(g, paint, 0, 0.497, 0, 1.18, 0.994, 0.431, 0.058)
  box(g, iron, 0, 0.455, 0.213, 0.956, 0.69, 0.036, 0.032)
  box(g, paint, 0, 0.455, 0.236, 0.921, 0.656, 0.031, 0.024)
  box(g, brass, 0, 0.691, 0.259, 0.721, 0.105, 0.025, 0.018)
  box(g, iron, 0, 0.691, 0.277, 0.654, 0.064, 0.015, 0.006)
  box(g, cream, 0, 0.41, 0.267, 0.431, 0.226, 0.023)
  for (const sign of sides) {
    box(g, mahogany, sign * 0.103, 0.448, 0.285, 0.245, 0.011, 0.01).rotation.z = sign * 0.536
    box(g, brass, -0.458, 0.423 + 0.186 * sign, 0.26, 0.082, 0.064, 0.032)
  }
  cyl(g, brass, 0.35, 0.426, 0.278, 0.049, 0.054, 'z')
  box(g, copper, 0, 1.004, 0, 1.283, 0.11, 0.543, 0.041)
}

function lifeRing(g: T.Group, paint: string) {
  for (const side of sides) box(g, paint, side * 0.359, 0.356, -0.156, 0.075, 0.712, 0.098, 0.02)
  const wheel = group(g, 0, 0.698, 0)
  ring(wheel, '#ee532a', 0, 0, 0, 0.51, 0.121)
  ring(wheel, cream, 0, 0, 0, 0.682, 0.018)
  for (let i = 0; i < 4; i++) {
    const strap = group(wheel)
    strap.rotation.z = (tau * (i + 0.5)) / 4
    box(strap, cream, 0, 0.508, 0, 0.172, 0.267, 0.263, 0.059)
    box(strap, cream, 0, 0.622, 0, 0.057, 0.134, 0.042)
  }
}

function optics(g: T.Group, paint: string) {
  box(g, iron, 0, 0.093, 0, 1.227, 0.186, 0.396, 0.041)
  for (const s of sides) {
    box(g, paint, s * 0.53, 0.397, 0, 0.115, 0.607, 0.163, 0.02)
    cyl(g, brass, s * 0.477, 0.647, 0, 0.092, 0.322, 'x')
  }
  const optic = group(g, 0, 0.645, 0)
  ring(optic, brass, 0, 0, 0, 0.446, 0.037)
  cyl(optic, '#5b9ac0', 0, 0, 0, 0.444, 0.246, 'z', 3).rotation.z = Math.PI / 2
  for (let i = 0; i < 3; i++) {
    const side = group(optic)
    side.rotation.z = (i * tau) / 3
    box(side, '#c4eae9', 0, -0.222, 0.131, 0.765, 0.022, 0.031)
    lamp(side, '#f1fffb', 0, 0.435, 0.018, 0.043)
  }
  for (let i = 0; i < 6; i++)
    luminous(
      g,
      ['#be7396', '#f09878', '#ffc570', '#f8de89', '#9ddcc8', '#9cb3f9'][i],
      (i - 2.5) * 0.154,
      0.094,
      0.208,
      0.141,
      0.046,
      0.024
    )
}

function rotor(g: T.Group, paint: string) {
  box(g, mahogany, 0, 0.416, -0.182, 0.142, 0.832, 0.129)
  const windmill = group(g, 0, 0.816, 0)
  cyl(windmill, brass, 0, 0, -0.066, 0.128, 0.273, 'z')
  for (let i = 0; i < 8; i++) {
    const blade = group(windmill)
    blade.rotation.z = (tau * i) / 8 + 0.214
    box(blade, iron, 0, 0.385, 0, 0.022, 0.728, 0.045)
    box(blade, i % 2 ? cream : paint, 0.07, 0.542, 0.022, 0.148, 0.359, 0.039, 0.015).rotation.y = -0.476
    box(blade, mahogany, 0.07, 0.676, 0.064, 0.149, 0.018, 0.023).rotation.y = -0.476
  }
  ring(windmill, iron, 0, 0, -0.014, 0.43, 0.014)
  cyl(windmill, red, 0, 0, 0.106, 0.081, 0.132, 'z')
}

function port(g: T.Group, paint: string) {
  for (const side of sides) box(g, iron, side * 0.404, 0.204, 0, 0.142, 0.415, 0.201, 0.018).rotation.z = -side * 0.423
  const dock = group(g, 0, 0.693, 0)
  ring(dock, steel, 0, 0, 0, 0.562, 0.098)
  ring(dock, iron, 0, 0, 0.106, 0.498, 0.033)
  ring(dock, paint, 0, 0, 0.095, 0.633, 0.026)
  for (let j = 0; j < 12; j++) {
    const jaw = group(dock)
    jaw.rotation.z = (tau * j) / 12
    box(jaw, iron, 0, 0.581, 0.118, 0.127, 0.221, 0.075, 0.017)
    luminous(jaw, j % 3 ? '#89f6ff' : '#ffc979', 0, 0.598, 0.162, 0.059, 0.12, 0.023)
  }
}

const retrofits: Record<JourneyId, Retrofit> = {
  'old-gate': [1.46, mahogany, wing],
  'northern-lights': [1.98, iron, lantern],
  'star-deck': [2.08, steel, greenhouse],
  'concert-stage': [1.49, iron, cue],
  kitchen: [2.81, mahogany, herbRack],
  workshop: [2.46, steel, (g, paint) => dial(g, paint, true)],
  observatory: [2.03, copper, starWheel],
  'record-shop': [1.77, iron, loudspeaker],
  retrofutura: [2.14, mahogany, (g, paint) => dial(g, paint, false)],
  'datacenter-1970s': [1.8, steel, (g, paint) => reel(g, paint, false)],
  'museum-1960s': [2.08, mahogany, ledger],
  'museum-1970s': [2.04, mahogany, bell],
  'museum-1980s': [2.02, iron, (g, paint) => reel(g, paint, true)],
  'museum-1990s': [2.03, steel, dish],
  'gaussian-workshop': [2.49, mahogany, chair],
  none: [2.3, iron, endBoard],
  'cinder-gate': [2.01, mahogany, letterbox],
  tidewatch: [1.94, steel, lifeRing],
  'aurora-post': [1.84, steel, optics],
  'storm-orchard': [1.96, mahogany, rotor],
  'star-ferry': [2.14, iron, port]
}

// Fit the two rear sockets to their own points on the slope. Keep the whole
// fitting inside the existing walk obstacle, including the dish and roof lip.
function supports(g: T.Group, id: JourneyId, x: number, z: number, rail: number, frame: string) {
  const rear = -0.568
  const trim = frame === mahogany ? brass : steel
  for (const sign of sides) {
    const u = 1.355 * sign
    const foot = grade(id, x + u, z + rear) - grade(id, x, z)
    const height = rail - foot
    if (frame === mahogany) box(g, frame, u, foot + height * 0.5, rear, 0.093, height, 0.086, 0.008)
    else cyl(g, frame, u, foot + height * 0.5, rear, 0.047, height)
    cyl(g, iron, u, foot + 0.057, rear, 0.082, 0.148)
    cyl(g, trim, u, rail - 0.058, rear, 0.066, 0.159)
    cyl(g, trim, u, rail - 0.341, rear, 0.058, 0.071)
    box(g, frame, u, rail - 0.184, -0.366, 0.066, 0.498, 0.064).rotation.x = 0.955
    cyl(g, brass, u, rail - 0.059, -0.162, 0.023, 0.057, 'z', 10)
  }
  box(g, frame, 0, rail - 0.058, -0.38, 2.835, 0.116, 0.476, 0.015)
  box(g, trim, 0, rail - 0.035, -0.133, 2.777, 0.027, 0.019)
}

export function fieldWorks(scene: JourneyScene, finishes: readonly number[]): T.Group {
  const root = new T.Group()
  const finish = finishes[2]
  if (finish !== 1 && finish !== 2) return root
  const { id } = scene
  const desk = scene.stage.things.find((t) => t.id === 'desk')
  if (!desk) return root
  const [x, , z] = desk.at
  const [height, frame, build] = retrofits[id]
  const fixture = group(root, x, grade(id, x, z), z)
  fixture.name = 'improvement-2'
  supports(fixture, id, x, z, height, frame)
  // A joint commission gets the full span. Rivals keep their own finishes
  // and install their two independently made entries side by side.
  for (const side of finish === 1 ? [0] : sides) {
    const mount = group(fixture, side * 0.686, height, -0.163)
    mount.scale.setScalar(side ? 0.722 : 1)
    const paint = side ? (side > 0 ? red : jade) : surveys[id].accent
    build(mount, paint)
  }
  assemble(fixture)
  fixture.traverse((child) => {
    if (!(child instanceof T.Mesh)) return
    child.raycast = () => {}
    if (child.material instanceof T.MeshStandardMaterial) {
      child.receiveShadow = child.castShadow = true
      child.material.color.setScalar(1.04)
      child.material.metalness = 0.23
      child.material.roughness = 0.57
    }
  })
  return root
}
