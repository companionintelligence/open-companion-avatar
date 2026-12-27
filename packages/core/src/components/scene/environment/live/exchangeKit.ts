import { Color, Group, Mesh, MeshStandardMaterial } from 'three'
import { assemble, box, cyl, disposeMuseum, group, lamp, luminous, ring, wire } from '../museum/kit'
import type { ExchangeStory } from './exchangeStories'

type XYZ = [number, number, number]

// Grip centres in metres, relative to the furniture. The actors face the +Z side.
// All props have a common sole 95 mm below the grip, even when the profiles differ.
export const exchangeInside: XYZ = [0, 1.085, 0.097]
export const exchangeTop: XYZ = [0.065, 1.275, 0.073]
const hinge: XYZ = [-0.17, 1.085, 0.178]
const pull: XYZ = [0.273, 0, 0.04]
const angle = (fraction: number) => ((-82 * Math.PI) / 180) * Math.min(1, Math.max(0, fraction))

// Same hinge and stem as the actual mesh. The director can sample the path
// in advance without moving the live latch or depending on the frame rate.
export function exchangeHandle(fraction: number): XYZ {
  const a = angle(fraction),
    c = Math.cos(a),
    s = Math.sin(a)
  return [hinge[0] + c * pull[0] + s * pull[2], hinge[1], hinge[2] - s * pull[0] + c * pull[2]]
}

const ink = '#17222d',
  graphite = '#303943',
  steel = '#b4c4c7',
  brass = '#dbaf69',
  copper = '#c86b3f'
const cream = '#f7e9be',
  oak = '#97603e',
  walnut = '#563422',
  cherry = '#ad3626',
  sides = [-1, 1]
const turn = Math.PI * 2

function frame(g: Group, type: ExchangeStory['furniture'], paint: string) {
  const wood = type === 'cupboard'
  const trim = wood ? brass : steel
  const side = wood ? oak : paint
  // Continuous top and sill. Keep the path between them clear for the moving hand.
  box(g, wood ? walnut : graphite, 0, 0.975, 0, 0.53, 0.03, 0.35, 0.005)
  box(g, wood ? oak : steel, 0, 1.171, 0, 0.54, 0.018, 0.36, 0.004)
  box(g, ink, 0, 1.076, -0.161, 0.506, 0.172, 0.019)
  for (const s of sides) {
    box(g, side, s * 0.208, 1.076, 0, 0.087, 0.172, 0.324, 0.004)
    box(g, trim, s * 0.232, 1.076, 0.163, 0.007, 0.163, 0.003)
    for (const y of [1.017, 1.135]) cyl(g, trim, s * 0.203, y, 0.164, 0.006, 0.004, 'z', 8)
  }
  if (type === 'case') {
    // Folding luggage stands with paired rails and real pivot pins.
    for (const s of sides) {
      for (const d of sides) {
        const x = s * (0.186 + d * 0.012)
        box(g, graphite, x, 0.496, 0, 0.022, 0.972, 0.029, 0.005).rotation.x = d * 0.304
        box(g, ink, x, 0.018, d * 0.145, 0.03, 0.036, 0.05, 0.006)
        box(g, steel, s * 0.251, 1.076, d * 0.144, 0.018, 0.18, 0.044, 0.005)
      }
      cyl(g, brass, s * 0.186, 0.496, 0, 0.017, 0.06, 'x', 12)
      cyl(g, steel, 0, 0.17, s * 0.102, 0.011, 0.375, 'x', 10)
    }
  } else if (type === 'hatch') {
    box(g, graphite, 0, 0.035, 0, 0.496, 0.07, 0.346, 0.016)
    box(g, side, 0, 0.515, 0, 0.345, 0.89, 0.265, 0.029)
    box(g, ink, 0, 0.63, 0.131, 0.24, 0.51, 0.018, 0.009)
    for (let i = 0; i < 8; i++) box(g, steel, 0, 0.45 + i * 0.05, 0.145, 0.205, 0.012, 0.017).rotation.x = -0.25
    for (const s of sides) cyl(g, steel, s * 0.199, 0.515, 0, 0.014, 0.89, 'y', 10)
  } else {
    box(g, ink, 0, 0.036, 0, 0.44, 0.072, 0.295, 0.007)
    box(g, wood ? walnut : graphite, 0, 0.516, 0, 0.498, 0.888, 0.315, 0.009)
    if (wood) {
      for (const s of sides) {
        box(g, oak, s * 0.118, 0.518, 0.162, 0.229, 0.846, 0.019, 0.006)
        box(g, walnut, s * 0.118, 0.52, 0.172, 0.176, 0.765, 0.006)
        box(g, '#81482d', s * 0.118, 0.52, 0.177, 0.149, 0.734, 0.007, 0.003)
        cyl(g, brass, s * 0.021, 0.811, 0.184, 0.013, 0.027, 'z', 14)
      }
    } else {
      for (let i = 0; i < 4; i++) {
        const y = 0.194 + i * 0.213
        box(g, side, 0, y, 0.162, 0.462, 0.207, 0.023, 0.01)
        box(g, ink, 0, y, 0.174, 0.135, 0.061, 0.004)
        box(g, cream, 0, y, 0.177, 0.104, 0.036, 0.004)
        box(g, trim, 0, y + 0.032, 0.185, 0.143, 0.014, 0.026, 0.004)
      }
    }
  }
}

function panel(g: Group, type: ExchangeStory['furniture'], paint: string) {
  const trim = type === 'cupboard' ? brass : steel
  box(g, ink, 0.17, -0.009, 0, 0.336, 0.178, 0.014, 0.005)
  box(g, paint, 0.17, -0.009, 0.008, 0.324, 0.166, 0.009, 0.004)
  for (const y of [-0.069, 0.051]) {
    box(g, trim, 0.028, y, 0.013, 0.056, 0.024, 0.006, 0.003)
    cyl(g, trim, 0, y, 0, 0.008, 0.047, 'y', 12)
    cyl(g, graphite, 0.044, y, 0.017, 0.003, 0.003, 'z', 8)
  }
  if (type === 'cupboard') {
    box(g, walnut, 0.144, -0.009, 0.013, 0.157, 0.127, 0.006, 0.003)
    box(g, oak, 0.144, -0.009, 0.017, 0.133, 0.106, 0.006, 0.003)
  } else if (type === 'hatch') {
    cyl(g, trim, 0.139, -0.009, 0.016, 0.064, 0.011, 'z')
    cyl(g, graphite, 0.139, -0.009, 0.023, 0.05, 0.006, 'z')
    for (let j = 0; j < 8; j++) {
      const a = (turn * j) / 8
      cyl(g, ink, 0.139 + 0.057 * Math.cos(a), -0.009 + 0.057 * Math.sin(a), 0.023, 0.003, 0.004, 'z', 6)
    }
    luminous(g, '#b7e3ec', 0.129, 0.017, 0.027, 0.042, 0.004, 0.002).rotation.z = 0.37
  } else if (type === 'locker') {
    for (let i = 0; i < 4; i++) {
      const y = 0.036 - i * 0.031
      box(g, ink, 0.147, y, 0.013, 0.165, 0.013, 0.003)
      box(g, paint, 0.147, y + 0.007, 0.017, 0.168, 0.006, 0.014).rotation.x = 0.24
    }
  } else {
    for (const x of [0.067, 0.219]) {
      box(g, walnut, x, -0.009, 0.014, 0.022, 0.176, 0.006)
      box(g, brass, x, 0, 0.018, 0.027, 0.034, 0.004)
      box(g, walnut, x, 0, 0.021, 0.016, 0.02, 0.003)
    }
  }
  const handle = group(g, ...pull)
  for (const y of [-0.056, 0.056]) {
    cyl(handle, trim, 0, y, -0.019, 0.0095, 0.044, 'z', 12)
    cyl(handle, graphite, 0, y, -0.026, 0.015, 0.005, 'z', 12)
  }
  cyl(handle, trim, 0, 0, 0, 0.011, 0.122, 'y', 16)
  return handle
}

function folio(g: Group, paint: string, object: string) {
  const letter = object === 'reply envelope'
  const width = letter ? 0.156 : 0.123
  box(g, paint, 0, -0.015, 0, width, 0.16, 0.013, 0.003)
  box(g, cream, 0, -0.015, 0.007, width - 0.013, 0.149, 0.004)
  if (letter) {
    for (const s of sides) {
      box(g, oak, 0.034 * s, 0.009, 0.01, 0.092, 0.002, 0.002).rotation.z = 0.737 * s
      box(g, paint, 0.034 * s, -0.055, 0.01, 0.092, 0.002, 0.002).rotation.z = -0.737 * s
    }
    cyl(g, cherry, 0, -0.022, 0.012, 0.016, 0.006, 'z')
    ring(g, copper, 0, -0.022, 0.016, 0.01, 0.0015)
  } else if (object === 'swallow rubbing') {
    // Two tapered strokes, a forked tail and the mason's curled stamp.
    for (const s of sides) {
      for (let k = 0; k < 3; k++)
        box(g, ink, s * 0.023, 0.012 - 0.005 * k, 0.01, 0.065 - k * 0.009, 0.005, 0.002).rotation.z = s * 0.71
      box(g, ink, s * 0.008, -0.031, 0.01, 0.003, 0.046, 0.002).rotation.z = s * 0.36
    }
    cyl(g, ink, 0, -0.005, 0.01, 0.011, 0.003, 'z')
    wire(g, cherry, 0.0018, [
      [0.044, -0.054, 0.011],
      [0.031, -0.057, 0.011],
      [0.033, -0.071, 0.011],
      [0.045, -0.07, 0.011],
      [0.044, -0.062, 0.011],
      [0.039, -0.062, 0.011]
    ])
  } else {
    for (let i = 0; i < 7; i++) {
      box(g, paint, 0, 0.026 - i * 0.011, 0.01, 0.085, 0.001, 0.002)
      box(g, ink, -0.021, 0.03 - i * 0.011, 0.01, i % 2 ? 0.029 : 0.04, 0.003, 0.002)
    }
    box(g, ink, 0, 0.046, 0.01, 0.073, 0.007, 0.002)
    wire(g, '#354779', 0.0012, [
      [0.001, -0.075, 0.011],
      [0.015, -0.056, 0.011],
      [0.01, -0.072, 0.011],
      [0.023, -0.064, 0.011],
      [0.034, -0.07, 0.011],
      [0.042, -0.065, 0.011]
    ])
  }
}

function reel(g: Group, paint: string, object: string) {
  const tape = object === 'broadcast reel'
  const count = tape ? 3 : object === 'title reel' ? 6 : 5
  cyl(g, ink, 0, -0.016, 0, 0.072, 0.031, 'z', 36)
  for (const s of sides) {
    cyl(g, paint, 0, -0.016, s * 0.017, 0.079, 0.004, 'z', 36)
    for (let j = 0; j < count; j++) {
      const a = (turn * j) / count
      const x = 0.048 * Math.cos(a),
        y = 0.048 * Math.sin(a) - 0.016
      cyl(g, ink, x, y, s * 0.019, tape ? 0.024 : 0.018, 0.002, 'z', 16)
      if (count === 6) cyl(g, cream, x, y, s * 0.021, 0.003, 0.002, 'z', 8)
    }
  }
  cyl(g, steel, 0, -0.016, 0, 0.024, 0.046, 'z')
  cyl(g, ink, 0, -0.016, 0, 0.01, 0.048, 'z', 8)
  box(g, tape ? cream : cherry, -0.047, 0.041, 0.02, 0.022, 0.008, 0.003).rotation.z = 0.69
}

function cartridge(g: Group, paint: string, object: string) {
  if (object === 'flight recorder') {
    box(g, paint, 0, -0.019, 0, 0.12, 0.152, 0.077, 0.01)
    for (const s of sides) {
      box(g, cream, 0, -0.014 + 0.049 * s, 0, 0.122, 0.014, 0.079, 0.003)
      for (const d of sides) cyl(g, ink, s * 0.047, -0.018 + d * 0.063, 0.039, 0.0035, 0.004, 'z', 8)
    }
    box(g, graphite, 0, -0.012, 0.039, 0.088, 0.05, 0.008, 0.004)
    box(g, ink, 0, 0.059, 0, 0.056, 0.009, 0.045)
    for (const s of sides) {
      cyl(g, steel, s * 0.019, -0.014, 0.043, 0.012, 0.002, 'z', 12)
      cyl(g, ink, s * 0.019, -0.014, 0.044, 0.009, 0.002, 'z', 12)
    }
  } else if (object === 'classroom disk') {
    box(g, paint, 0, -0.02, 0, 0.147, 0.15, 0.011, 0.003)
    box(g, cream, 0, -0.043, 0.006, 0.111, 0.085, 0.002)
    const stripes = [cherry, copper, brass, '#3ca773', '#5971bf', '#875899']
    stripes.forEach((c, i) => {
      box(g, c, -0.043 + 0.017 * i, -0.019, 0.008, 0.014, 0.008, 0.001)
    })
    for (let i = 0; i < 3; i++) box(g, steel, 0, -0.037 - i * 0.017, 0.008, 0.095, 0.002, 0.001)
    box(g, steel, -0.008, 0.031, 0, 0.083, 0.049, 0.015)
    box(g, ink, 0.016, 0.031, 0.008, 0.017, 0.042, 0.002)
    cyl(g, steel, 0, -0.019, -0.006, 0.021, 0.002, 'z')
  } else {
    box(g, ink, 0, -0.021, 0, 0.129, 0.148, 0.022, 0.003)
    box(g, paint, 0, -0.019, 0.01, 0.11, 0.103, 0.004)
    box(g, steel, 0, 0.055, 0, 0.087, 0.013, 0.018)
    for (const x of [0.024, 0.034]) box(g, ink, x, 0.059, 0, 0.006, 0.007, 0.02)
    for (const s of sides) box(g, graphite, s * 0.052, -0.021, 0.013, 0.006, 0.146, 0.005)
    wire(g, cream, 0.0016, [
      [-0.034, -0.041, 0.014],
      [-0.007, -0.028, 0.014],
      [0.015, -0.009, 0.014],
      [0.025, 0.019, 0.014]
    ])
  }
}

function key(g: Group, paint: string, object: string) {
  const bus = object === 'school bus key'
  const alloy = bus ? brass : steel
  // An enamel key tag on a leather loop, with the key laid against the front.
  box(g, paint, 0, -0.029, 0, 0.077, 0.132, 0.02, 0.009)
  box(g, ink, 0, 0.018, 0.01, 0.075, 0.012, 0.004)
  ring(g, walnut, -0.008, 0.041, 0, 0.022, 0.004)
  ring(g, alloy, -0.011, 0.018, 0.014, 0.017, 0.004)
  box(g, alloy, -0.011, -0.038, 0.014, 0.009, 0.083, 0.005)
  for (const y of [-0.052, -0.062, -0.077]) box(g, alloy, -0.003, y, 0.014, 0.014, 0.006, 0.005)
  if (bus) {
    box(g, ink, 0.018, 0, 0.012, 0.02, 0.005, 0.003)
    box(g, ink, 0.018, -0.014, 0.012, 0.005, 0.032, 0.003).rotation.z = -0.46
  } else {
    for (const y of [-0.01, -0.054]) box(g, ink, 0.017, y, 0.011, 0.019, 0.025, 0.003)
    for (const y of [-0.01, -0.054]) box(g, cream, 0.017, y, 0.013, 0.006, 0.019, 0.002)
  }
}

function lantern(g: Group, paint: string, object: string) {
  if (object === 'count-in lamp') {
    box(g, graphite, 0, -0.015, 0, 0.122, 0.16, 0.069, 0.011)
    box(g, paint, 0, -0.014, 0.034, 0.108, 0.115, 0.012, 0.005)
    for (const y of [-0.075, 0.048]) box(g, steel, 0, y, 0.035, 0.088, 0.005, 0.004)
    for (const s of sides) {
      cyl(g, steel, 0.025 * s, -0.014, 0.042, 0.022, 0.004, 'z', 18)
      cyl(g, ink, 0.025 * s, -0.014, 0.044, 0.018, 0.003, 'z', 18)
    }
    return
  }
  const marine = object === 'signal lamp'
  const trim = marine ? brass : graphite
  cyl(g, trim, 0, -0.083, 0, 0.049, 0.024)
  cyl(g, paint, 0, -0.011, 0, 0.036, 0.114)
  cyl(g, trim, 0, 0.048, 0, 0.048, 0.023)
  cyl(g, paint, 0, 0.063, 0, 0.025, 0.012)
  for (const s of sides) {
    cyl(g, trim, 0, -0.014 + s * 0.051, 0, 0.044, 0.014)
    for (const d of sides) cyl(g, trim, s * 0.033, -0.014, d * 0.027, 0.0035, 0.108, 'y', 9)
  }
  if (marine) {
    cyl(g, graphite, 0, -0.014, 0.033, 0.033, 0.021, 'z')
    cyl(g, paint, 0, -0.014, 0.043, 0.028, 0.005, 'z')
  } else {
    for (const s of sides) luminous(g, '#ffdf97', 0, -0.011, s * 0.034, 0.028, 0.079, 0.006)
    for (const y of [0.009, -0.037]) cyl(g, brass, 0, y, 0, 0.04, 0.004)
  }
}

function piece(g: Group, story: ExchangeStory, paint: string) {
  const { shape, object } = story
  switch (shape) {
    case 'folio':
      return folio(g, paint, object)
    case 'lantern':
      return lantern(g, paint, object)
    case 'key':
      return key(g, paint, object)
    case 'cartridge':
      return cartridge(g, paint, object)
    case 'reel':
      return reel(g, paint, object)
    case 'tin':
      if (object === 'bean tin') {
        cyl(g, paint, 0, -0.014, 0, 0.052, 0.15)
        cyl(g, cream, 0, -0.01, 0, 0.0525, 0.067)
        for (const s of sides) {
          cyl(g, steel, 0, -0.014 + s * 0.077, 0, 0.055, 0.008)
          wire(g, oak, 0.006, [
            [0.008 * s, -0.016, 0.052],
            [0.014 * s, -0.009, 0.052],
            [0.01 * s, 0.001, 0.052]
          ])
          cyl(g, brass, 0, -0.01 + s * 0.026, 0, 0.053, 0.003)
        }
        ring(g, steel, 0, 0.067, 0, 0.044, 0.002).rotation.x = Math.PI / 2
      } else {
        box(g, paint, 0, -0.022, 0, 0.15, 0.146, 0.095, 0.009)
        box(g, graphite, 0, 0.03, 0, 0.151, 0.008, 0.096)
        box(g, steel, 0, 0.049, 0, 0.154, 0.03, 0.1, 0.006)
        box(g, cream, 0, -0.033, 0.048, 0.099, 0.034, 0.003)
        for (const s of sides) box(g, graphite, s * 0.053, 0.024, 0.049, 0.017, 0.035, 0.007)
        for (let i = 0; i < 7; i++) box(g, ink, -0.036 + i * 0.012, -0.033 + (i % 2) * 0.006, 0.05, 0.006, 0.01, 0.002)
      }
      return
    case 'vial': {
      for (const y of [-0.085, 0.055]) cyl(g, graphite, 0, y, 0, 0.038, 0.02)
      const glass = cyl(g, '#aeddf0', 0, -0.015, 0, 0.034, 0.13)
      Object.assign(glass.material, { transparent: true, opacity: 0.2, depthWrite: false })
      wire(g, '#4e812c', 0.003, [
        [0, -0.076, 0],
        [0.009, -0.033, 0],
        [-0.005, 0.008, 0],
        [0.005, 0.029, 0]
      ])
      for (const s of sides) {
        box(g, paint, 0.008 * s, 0.01 * s, 0, 0.015, 0.039, 0.018, 0.007).rotation.z = s * -0.88
      }
      for (let i = -1; i <= 1; i++)
        wire(g, cream, 0.0015, [
          [0.006, -0.046, 0],
          [i * 0.017, -0.056, i * 0.01],
          [i * 0.02, -0.069, 0],
          [i * 0.008, -0.076, 0]
        ])
      return
    }
    case 'sample':
      if (object === 'oak offcut') {
        box(g, paint, 0, -0.014, 0, 0.083, 0.162, 0.066, 0.004)
        for (let i = -3; i <= 3; i++) {
          const x = 0.009 * i
          wire(g, oak, 0.0008, [
            [x, -0.09, 0.033],
            [x + 0.005, -0.044, 0.033],
            [x - 0.002, 0.02, 0.033],
            [x, 0.058, 0.033]
          ])
        }
        for (let j = 0; j < 7; j++)
          box(g, cream, 0.012, -0.04 + j * 0.008, 0.034, 0.029, 0.0015, 0.001).rotation.z = 0.71
      } else {
        cyl(g, graphite, 0, -0.083, 0, 0.055, 0.024)
        cyl(g, brass, 0, -0.063, 0, 0.028, 0.017)
        cyl(g, paint, 0, 0.004, 0, 0.057, 0.117, 'y', 3).rotation.y = Math.PI / 3
        box(g, steel, 0, -0.017, 0.03, 0.088, 0.008, 0.004)
        for (const s of sides) cyl(g, steel, 0.049 * s, 0.004, 0.028, 0.002, 0.116, 'y', 8)
        for (const x of [-0.033, -0.011, 0.011, 0.033]) {
          cyl(g, graphite, x, -0.014, 0.032, 0.008, 0.004, 'z', 10)
          cyl(g, paint, x, -0.014, 0.034, 0.006, 0.002, 'z', 10)
        }
      }
      return
    case 'tool':
      box(g, paint, 0, -0.048, 0, 0.034, 0.094, 0.02, 0.006)
      box(g, steel, 0, 0.014, 0, 0.022, 0.06, 0.009, 0.003)
      cyl(g, steel, 0, 0.029, 0, 0.02, 0.01, 'z').scale.y = 0.75
      // The fifteen stamped on the open-end spanner is the hub size in the story.
      box(g, graphite, -0.005, 0.029, 0.005, 0.002, 0.014, 0.001)
      for (const y of [0.023, 0.029, 0.035]) box(g, graphite, 0.004, y, 0.005, 0.008, 0.002, 0.001)
      for (const s of sides) box(g, graphite, 0.004 + s * 0.003, 0.029 - s * 0.003, 0.005, 0.002, 0.006, 0.001)
      for (const s of sides) box(g, steel, 0.014 * s, 0.048, 0, 0.011, 0.041, 0.01, 0.002).rotation.z = s * -0.095
      for (let i = 0; i < 5; i++) box(g, ink, 0, -0.073 + 0.011 * i, 0.01, 0.023, 0.003, 0.002)
      return
    case 'spool':
      for (const s of sides) cyl(g, walnut, 0, -0.014 + s * 0.074, 0, 0.059, 0.014)
      cyl(g, copper, 0, -0.014, 0, 0.045, 0.14)
      for (let j = 0; j < 16; j++) cyl(g, j % 3 ? paint : brass, 0, -0.076 + j * 0.0083, 0, 0.047, 0.005)
      cyl(g, ink, 0, 0.067, 0, 0.015, 0.003)
      wire(g, brass, 0.002, [
        [0, -0.074, 0.047],
        [0.045, -0.06, 0.022],
        [0.057, -0.026, 0.005],
        [0.041, 0.008, 0.023],
        [0.008, 0.016, 0.047]
      ])
  }
}

// Light up a lens, a glint or a recorder LED at the beats in the pair's line.
// The phase comes from the performance, so pausing also holds the light.
function focusLight(object: Group, name: string) {
  const count = name === 'count-in lamp',
    signal = name === 'signal lamp'
  const recorder = name === 'flight recorder'
  if (!count && !signal && !recorder && name !== 'survey prism') return () => {}
  const light = lamp(
    object,
    signal ? '#7affb9' : recorder ? '#ffef88' : '#fff6e8',
    0,
    -0.014,
    count ? 0.047 : signal ? 0.048 : recorder ? 0.046 : 0.036,
    count ? 0.017 : signal ? 0.025 : 0.007
  )
  light.visible = false
  light.name = 'exchange-light'
  return (progress: number) => {
    const beats = Math.min(3.99, Math.max(0, progress * 4))
    const index = Math.floor(beats)
    const duration = signal && index === 2 ? 0.91 : 0.56
    const t = (beats - index) / duration
    light.visible = t > 0 && t < 1 && (!(recorder || signal) || index < 3)
    if (!light.visible) return
    const radius = Math.min(1, 5 * t, 5 * (1 - t))
    light.scale.set(radius, radius, 0.18)
    light.position.x = signal
      ? 0
      : count
        ? index % 2
          ? 0.025
          : -0.025
        : recorder
          ? index % 2
            ? 0.019
            : -0.019
          : (index - 1.5) * 0.022
  }
}

function finish(g: Group, metal: boolean) {
  // Bake each rigid part in its own local frame. Preserve the empty pull
  // transform for the director, plus the clear capsule and glowing lenses.
  assemble(g)
  g.traverse((n) => {
    if (!(n instanceof Mesh) || !(n.material instanceof MeshStandardMaterial) || n.material.transparent) return
    n.castShadow = n.receiveShadow = true
    n.material.color.setScalar(1.02)
    n.material.roughness = metal ? 0.41 : 0.66
    n.material.metalness = metal ? 0.26 : 0.075
    const { normal, color } = n.geometry.attributes
    for (let i = 0; i < color.count; i++) {
      const shade = 0.85 + 0.15 * normal.getY(i)
      color.setXYZ(i, color.getX(i) * shade, color.getY(i) * shade, color.getZ(i) * shade)
    }
  })
}

export function makeExchangeKit(story: ExchangeStory) {
  const root = new Group(),
    door = new Group(),
    object = new Group()
  const { furniture, shape } = story
  const paint = new Color(story.tint)
  const finishColor =
    '#' +
    paint
      .clone()
      .lerp(new Color(furniture === 'cupboard' ? walnut : ink), 0.76)
      .getHexString()
  frame(root, furniture, finishColor)
  const handle = panel(door, furniture, finishColor)
  piece(object, story, '#' + paint.getHexString())
  finish(root, furniture !== 'cupboard')
  finish(door, furniture !== 'cupboard')
  finish(object, shape !== 'folio' && shape !== 'sample')
  const setFocus = focusLight(object, story.object)
  root.name = 'exchange-kit'
  door.name = 'exchange-door'
  handle.name = 'exchange-handle'
  object.name = 'exchange-object'
  door.userData.item = story.door
  object.userData.item = story.object
  door.position.set(...hinge)
  object.position.set(...exchangeInside)
  root.add(door, object)
  return {
    root,
    door,
    handle,
    object,
    setFocus,
    setOpen(fraction: number) {
      door.rotation.y = angle(fraction)
    },
    dispose() {
      disposeMuseum(root)
    }
  }
}
