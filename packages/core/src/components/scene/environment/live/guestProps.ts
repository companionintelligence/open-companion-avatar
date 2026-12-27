import * as T from 'three'
import { type Kit, type V, tau } from '../dioramas/kit'
import type { JourneyId } from '../environmentTypes'
import { assemble, box, cyl, group, label, lamp, luminous, motion, ring, wire } from '../museum/kit'

type Bench = 'trestle' | 'drawer' | 'cart' | 'pedestal' | 'folding'
type Play = (elapsed: number, progress: number) => void
type Builder = (bench: T.Group) => Play
const sides = [-1, 1]
const iron = '#28333c',
  coal = '#151724',
  tin = '#acbac0',
  silver = '#d2d5d0',
  sea = '#24636c',
  ochre = '#c9904b',
  brass = '#d8ac63',
  oak = '#885334',
  wine = '#80332c',
  red = '#c44027',
  bone = '#e9dfbf',
  paper = '#fff2d4',
  ink = '#28283c',
  amber = '#ffac40',
  green = '#a4fcbc'

// The bench is measured from the work surface. Keep the silhouettes of
// portable field equipment distinct from the heavier office machines.
function furniture(g: T.Group, kind: Bench, finish: string, width: number) {
  const x = width / 2 - 0.087
  box(g, finish, 0, -0.033, 0, width, 0.066, 0.74, 0.016)
  if (kind === 'pedestal') {
    box(g, iron, 0, -0.097, 0, width * 0.78, 0.072, 0.54, 0.024)
    for (const s of sides) {
      cyl(g, tin, s * 0.23, -0.44, 0, 0.064, 0.635)
      for (const y of [-0.17, -0.71]) cyl(g, iron, s * 0.23, y, 0, 0.085, 0.055)
    }
    box(g, finish, 0, -0.768, 0, width * 0.88, 0.076, 0.68, 0.023)
    for (const s of sides) for (const z of sides) cyl(g, coal, s * x * 0.8, -0.812, z * 0.27, 0.048, 0.016)
    return
  }
  for (const s of sides) {
    if (kind === 'folding') {
      for (const z of sides) {
        cyl(g, silver, s * x, -0.439, z * 0.01, 0.02, 0.874, 'y', 10).rotation.x = z * 0.59
        cyl(g, coal, s * x, -0.785, z * 0.247, 0.026, 0.048, 'y', 10).rotation.x = -z * 0.59
      }
      cyl(g, iron, s * x, -0.43, 0, 0.039, 0.064, 'x')
      cyl(g, iron, 0, -0.179, s * 0.19, 0.018, 2 * x, 'x')
      continue
    }
    for (const z of sides) {
      const leg = s * x,
        depth = z * 0.269
      if (kind === 'cart') {
        cyl(g, tin, leg, -0.37, depth, 0.03, 0.64)
        cyl(g, coal, leg, -0.753, depth, 0.067, 0.05, 'z')
        cyl(g, tin, leg, -0.753, depth, 0.038, 0.057, 'z')
        box(g, iron, leg, -0.696, depth, 0.044, 0.108, 0.083, 0.007)
      } else {
        box(g, finish, leg, -0.443, depth, 0.078, 0.754, 0.077, 0.006)
        box(g, kind === 'drawer' ? brass : iron, leg, -0.796, depth, 0.081, 0.048, 0.08, 0.004)
      }
    }
    if (kind === 'trestle') {
      box(g, oak, s * x, -0.517, 0, 0.081, 0.085, 0.624)
      box(g, finish, s * (x - 0.14), -0.327, 0, 0.044, 0.579, 0.051).rotation.z = -s * 0.53
    }
    if (kind === 'drawer') {
      box(g, oak, s * (x + 0.015), -0.211, 0, 0.057, 0.31, 0.655, 0.007)
      box(g, finish, s * x * 0.49, -0.186, 0, x - 0.019, 0.204, 0.667, 0.013)
      box(g, brass, s * x * 0.49, -0.182, 0.338, 0.153, 0.055, 0.011, 0.005)
      wire(g, brass, 0.008, [
        [-0.051, -0.178, 0.34],
        [-0.052, -0.209, 0.365],
        [0, -0.218, 0.366],
        [0.052, -0.209, 0.365],
        [0.051, -0.178, 0.34]
      ]).position.x = s * x * 0.49
    }
  }
  if (kind === 'trestle') {
    box(g, oak, 0, -0.52, 0, width - 0.08, 0.047, 0.097)
    box(g, finish, 0, -0.119, 0, width - 0.21, 0.108, 0.53)
  } else if (kind === 'cart') {
    box(g, finish, 0, -0.653, 0, width - 0.045, 0.045, 0.68, 0.016)
    for (const s of sides) cyl(g, silver, 0, -0.584, s * 0.27, 0.012, 2 * x, 'x')
    for (let j = 0; j < 3; j++) {
      box(g, finish === sea ? bone : iron, 0.224, -0.607 + j * 0.054, -0.04, width * 0.446, 0.05, 0.354, 0.019)
      box(g, tin, 0.224, -0.608 + j * 0.054, 0.138, width * 0.372, 0.018, 0.009, 0.004)
    }
  } else if (kind === 'drawer') box(g, oak, 0, -0.325, 0, width - 0.09, 0.059, 0.682, 0.008)
}

function plunger(g: T.Group, color: string) {
  cyl(g, iron, 0, 0.048, 0.302, 0.068, 0.096)
  cyl(g, tin, 0, 0.071, 0.302, 0.055, 0.048)
  cyl(g, brass, 0, 0.121, 0.302, 0.022, 0.076)
  cyl(g, color, 0, 0.166, 0.302, 0.058, 0.028)
  ring(g, tin, 0, 0.177, 0.302, 0.043, 0.005).rotation.x = Math.PI / 2
}
function fingerSwitch(g: T.Group, color: string) {
  box(g, iron, 0, 0.04, 0.311, 0.179, 0.079, 0.103, 0.008)
  cyl(g, tin, 0, 0.097, 0.31, 0.045, 0.039)
  cyl(g, iron, 0, 0.143, 0.31, 0.011, 0.112).rotation.x = 0.39
  cyl(g, color, 0, 0.201, 0.335, 0.021, 0.111, 'x')
}
function rocker(g: T.Group, color: string) {
  box(g, iron, 0, 0.076, 0.288, 0.209, 0.152, 0.151, 0.023)
  box(g, tin, 0, 0.153, 0.29, 0.119, 0.017, 0.094, 0.007)
  box(g, color, 0, 0.178, 0.292, 0.084, 0.043, 0.072, 0.007).rotation.x = 0.25
  for (const s of sides) cyl(g, silver, 0.07 * s, 0.078, 0.366, 0.012, 0.007, 'z', 8)
}
function spool(g: T.Group, x: number, y: number, z: number, r: number, paint: string) {
  const rotor = motion(g, 'reel', 'spin', x, y, z)
  cyl(rotor, coal, 0, 0, 0, r, 0.048, 'z')
  ring(rotor, paint, 0, 0, 0.025, r * 0.918, r * 0.063)
  for (let j = 0; j < 3; j++) box(rotor, paint, 0, 0, 0.026, r * 1.82, r * 0.139, 0.008).rotation.z = (tau * j) / 6
  cyl(rotor, tin, 0, 0, 0.038, r * 0.203, 0.019, 'z')
  cyl(rotor, coal, 0, 0, 0.051, r * 0.082, 0.008, 'z')
  return rotor
}

function kettle(g: T.Group): Play {
  const pot = group(g, -0.067, 0, -0.027)
  cyl(pot, iron, 0, 0.043, 0, 0.286, 0.086)
  cyl(pot, '#b96537', 0, 0.215, 0, 0.267, 0.313)
  for (const y of [0.092, 0.358]) ring(pot, brass, 0, y, 0, 0.268, 0.012).rotation.x = Math.PI / 2
  cyl(pot, iron, 0, 0.373, 0, 0.252, 0.009)
  cyl(pot, '#dc7b33', 0, 0.379, 0, 0.244, 0.006)
  for (let j = 0; j < 18; j++)
    box(
      pot,
      j % 2 ? bone : '#608336',
      Math.sin(j * 3.78) * 0.2,
      0.385,
      Math.cos(j * 4.72) * 0.118,
      0.029,
      0.009,
      0.021
    ).rotation.y = j
  for (const s of sides)
    wire(pot, iron, 0.016, [
      [0.258 * s, 0.288, -0.092],
      [0.341 * s, 0.292, -0.103],
      [0.35 * s, 0.292, 0.092],
      [0.258 * s, 0.288, 0.092]
    ])
  const lid = motion(pot, 'lid', 'spin', 0, 0.396, -0.219)
  cyl(lid, tin, 0, 0, 0.219, 0.279, 0.022)
  cyl(lid, silver, 0, 0.016, 0.219, 0.24, 0.019)
  cyl(lid, iron, 0, 0.049, 0.219, 0.055, 0.058)
  wire(lid, iron, 0.011, [
    [-0.029, 0.004, 0.466],
    [-0.02, 0.024, 0.554],
    [0.13, 0.024, 0.55],
    [0.133, 0.001, 0.46]
  ])
  wire(pot, brass, 0.016, [
    [0.067, 0.222, 0.263],
    [0.067, 0.221, 0.347],
    [0.067, 0.345, 0.348],
    [0.067, 0.412, 0.324]
  ])
  cyl(pot, iron, 0.067, 0.215, 0.372, 0.033, 0.144, 'x')
  const steam = motion(pot, 'steam', 'on', 0, 0.375, 0)
  for (let j = -1; j <= 1; j++)
    wire(steam, '#e7ddd0', 0.009, [
      [j * 0.09, 0.003, 0.103],
      [j * 0.09 - 0.021, 0.062, 0.083],
      [j * 0.09 + 0.014, 0.122, 0.095],
      [j * 0.09 - 0.008, 0.193, 0.072]
    ])
  for (let i = 0; i < 5; i++) {
    cyl(g, bone, 0.474, 0.046 + i * 0.041, 0.066, 0.138, 0.074).scale.y = 0.91

    ring(g, sea, 0.474, 0.081 + i * 0.041, 0.066, 0.138, 0.006).rotation.x = Math.PI / 2
  }
  cyl(g, oak, 0.474, 0.247, 0.066, 0.122, 0.008)
  cyl(g, oak, -0.525, 0.113, -0.149, 0.078, 0.226)
  wire(g, tin, 0.011, [
    [-0.522, 0.115, -0.149],
    [-0.503, 0.356, -0.144],
    [-0.478, 0.494, -0.115]
  ])
  cyl(g, silver, -0.48, 0.493, -0.102, 0.064, 0.039, 'z').scale.y = 1.2
  cyl(g, iron, -0.48, 0.493, -0.081, 0.054, 0.006, 'z').scale.y = 1.2
  for (let j = 0; j < 2; j++)
    box(g, j ? ink : brass, -0.514, 0.111, -0.064, 0.092 - j * 0.034, 0.058 - j * 0.049, 0.017)
  wire(pot, iron, 0.016, [
    [-0.088, 0.309, -0.22],
    [-0.088, 0.382, -0.22],
    [0.088, 0.382, -0.22],
    [0.088, 0.309, -0.22]
  ])
  return (t, a) => {
    lid.rotation.x = -0.227 * a
    steam.visible = a > 0.53
    steam.scale.y = 0.79 + 0.19 * Math.sin(4 * t)
    steam.position.x = 0.029 * Math.sin(2 * t)
  }
}

function pannier(g: T.Group): Play {
  box(g, red, 0, 0.135, -0.054, 0.815, 0.269, 0.448, 0.047)
  for (const s of sides) {
    box(g, wine, s * 0.447, 0.131, -0.047, 0.152, 0.245, 0.365, 0.043)
    box(g, coal, s * 0.325, 0.143, 0.165, 0.061, 0.253, 0.021, 0.006)
    box(g, silver, s * 0.325, 0.212, 0.185, 0.081, 0.059, 0.035, 0.006)
    box(g, bone, s * 0.18, 0.136, 0.174, 0.121, 0.032, 0.012)
  }
  box(g, coal, 0, 0.272, -0.052, 0.752, 0.01, 0.414)
  for (let i = -2; i <= 2; i++) {
    cyl(g, paper, i * 0.124, 0.281, 0.034, 0.055, 0.131, 'z')
    cyl(g, ochre, i * 0.124, 0.281, 0.104, 0.03, 0.01, 'z')
  }
  const lid = motion(g, 'flap', 'spin', 0, 0.277, -0.27)
  box(lid, red, 0, 0.055, 0.225, 0.829, 0.109, 0.461, 0.034)
  box(lid, iron, 0, -0.004, 0.24, 0.679, 0.016, 0.36, 0.007)
  for (const s of sides)
    for (const j of [0, 1]) {
      cyl(lid, ochre, s * (0.107 + j * 0.128), -0.014, 0.244, 0.049, 0.016)
      cyl(lid, coal, s * (0.107 + j * 0.128), -0.025, 0.244, 0.04, 0.014)
    }
  wire(lid, coal, 0.017, [
    [-0.126, 0.096, 0.235],
    [-0.112, 0.168, 0.235],
    [0.112, 0.168, 0.235],
    [0.126, 0.096, 0.235]
  ])
  for (const s of sides) box(g, bone, 0, 0.129, 0.182, s === 1 ? 0.162 : 0.034, s === 1 ? 0.034 : 0.162, 0.013)
  box(g, iron, 0, 0.216, 0.225, 0.129, 0.063, 0.093, 0.013)
  wire(g, coal, 0.014, [
    [-0.05, 0.226, 0.245],
    [-0.049, 0.2, 0.349],
    [0.05, 0.2, 0.349],
    [0.05, 0.226, 0.245]
  ])
  return (_, a) => {
    lid.rotation.x = -0.56 * a
  }
}

function safeLight(g: T.Group): Play {
  cyl(g, iron, -0.392, 0.032, -0.146, 0.171, 0.064)
  wire(g, iron, 0.025, [
    [-0.392, 0.033, -0.146],
    [-0.392, 0.46, -0.146],
    [-0.28, 0.508, -0.146],
    [-0.061, 0.491, -0.146]
  ])
  const hood = group(g, -0.063, 0.453, -0.124)
  hood.rotation.x = -0.31
  for (let j = 0; j < 5; j++) cyl(hood, j === 4 ? wine : iron, 0, -j * 0.033, 0, 0.085 + 0.018 * j, 0.039)
  cyl(hood, wine, 0, -0.157, 0, 0.146, 0.017)
  const glow = motion(hood, 'filter', 'on')
  lamp(glow, '#ff4b2b', 0, -0.141, 0, 0.076)
  box(g, iron, 0.112, 0.046, -0.054, 0.638, 0.088, 0.431, 0.016)
  box(g, paper, 0.112, 0.092, -0.054, 0.553, 0.007, 0.367)
  const image = motion(g, 'exposure', 'on')
  luminous(image, '#ec5636', 0.112, 0.098, -0.054, 0.517, 0.004, 0.33)
  for (let j = 0; j < 19; j++)
    cyl(
      image,
      ink,
      0.13 + 0.229 * Math.cos(j * 4.9),
      0.101,
      -0.054 + 0.136 * Math.sin(j * 3.2),
      0.006 + (j % 3) * 0.003,
      0.003
    )
  for (const z of [-0.16, 0.037]) {
    cyl(g, wine, 0.543, 0.121, z, 0.074, 0.242)
    cyl(g, iron, 0.543, 0.251, z, 0.05, 0.065)
    cyl(g, bone, 0.543, 0.122, z, 0.075, 0.101)
  }
  fingerSwitch(g, red)
  return (_, a) => {
    glow.visible = a > 0.03
    image.visible = a > 0.09
    image.scale.x = 0.1 + 0.9 * a
  }
}

function cassette(g: T.Group): Play {
  box(g, iron, 0, 0.223, -0.041, 1.07, 0.435, 0.395, 0.026)
  box(g, tin, 0, 0.224, 0.159, 1.05, 0.419, 0.025, 0.009)
  const hubs: T.Group[] = []
  for (const s of sides) {
    const x = 0.264 * s
    box(g, coal, x, 0.229, 0.178, 0.438, 0.221, 0.025, 0.011)
    box(g, s < 0 ? bone : ochre, x, 0.229, 0.191, 0.381, 0.181, 0.016, 0.011)
    box(g, iron, x, 0.224, 0.202, 0.311, 0.103, 0.009, 0.018)
    for (const h of sides) hubs.push(spool(g, x + h * 0.094, 0.224, 0.205, 0.046, paper))
    for (let j = 0; j < 6; j++) {
      box(
        g,
        j === 4 && s > 0 ? red : coal,
        x - 0.171 + j * 0.069,
        0.066,
        0.218,
        0.055,
        0.066,
        0.134,
        0.009
      ).rotation.x = 0.12
      box(g, j === 2 ? green : amber, x - 0.155 + j * 0.062, 0.388, 0.175, 0.037, 0.012, 0.005)
    }
  }
  const signal = motion(g, 'meter', 'on')
  for (const s of sides)
    for (let j = 0; j < 8; j++)
      luminous(signal, j > 5 ? amber : green, 0.258 * s - 0.174 + j * 0.048, 0.388, 0.182, 0.035, 0.017, 0.008)
  for (let j = 0; j < 3; j++)
    box(g, j === 2 ? red : coal, -0.27, 0.461 + 0.042 * j, -0.033, 0.323, 0.04, 0.188, 0.011).rotation.y = j * 0.104
  rocker(g, red)
  return (t, a) => {
    signal.visible = a > 0
    signal.scale.y = 0.986 + 0.029 * Math.sin(t * 5)
    hubs.forEach((h, i) => {
      h.rotation.z = -t * (i % 2 ? 4 : 3)
    })
  }
}

function punch(g: T.Group): Play {
  box(g, sea, 0, 0.209, -0.11, 0.581, 0.418, 0.401, 0.044)
  box(g, iron, 0, 0.035, -0.059, 0.632, 0.07, 0.514, 0.016)
  box(g, coal, 0, 0.425, -0.1, 0.33, 0.019, 0.061, 0.007)
  cyl(g, iron, 0, 0.233, 0.092, 0.169, 0.049, 'z')
  cyl(g, bone, 0, 0.233, 0.119, 0.154, 0.014, 'z')
  ring(g, brass, 0, 0.233, 0.127, 0.158, 0.011)
  for (let i = 0; i < 12; i++) {
    const a = (tau * i) / 12
    box(g, ink, 0.129 * Math.cos(a), 0.233 + 0.129 * Math.sin(a), 0.13, 0.022, 0.007, 0.004).rotation.z = a
  }
  box(g, coal, 0.049, 0.232, 0.135, 0.105, 0.011, 0.009)
  box(g, wine, -0.007, 0.277, 0.146, 0.012, 0.108, 0.012).rotation.z = 0.16
  const card = motion(g, 'timecard', 'spin', 0, 0.431, -0.1)
  box(card, paper, 0, 0.067, 0, 0.252, 0.151, 0.006)
  for (let i = 0; i < 4; i++) box(card, sea, 0, 0.027 + i * 0.028, 0.004, 0.217, 0.005, 0.003)
  const imprint = motion(card, 'ink', 'on')
  label(imprint, '07  /  04', wine, 0.032, 0.072, 0.008, 0.144, 0.048)
  box(g, oak, 0.435, 0.131, -0.064, 0.247, 0.261, 0.256, 0.012)
  for (let i = 0; i < 7; i++)
    box(g, i % 2 ? bone : paper, 0.436, 0.262 + i * 0.012, -0.147 + i * 0.025, 0.199, 0.179, 0.007)
  for (let i = 0; i < 4; i++) box(g, i % 2 ? wine : oak, -0.456, 0.019 + 0.038 * i, -0.014, 0.237, 0.037, 0.327, 0.008)
  wire(g, tin, 0.017, [
    [0.253, 0.259, 0.07],
    [0.312, 0.2, 0.281],
    [0.26, 0.189, 0.347],
    [0, 0.189, 0.347]
  ])
  cyl(g, wine, 0.043, 0.19, 0.347, 0.04, 0.201, 'x')
  return (t, a) => {
    card.position.y = 0.431 - 0.123 * Math.sin(a * Math.PI)
    imprint.visible = t > 0.35
  }
}

function addingMachine(g: T.Group): Play {
  box(g, sea, -0.062, 0.105, -0.018, 0.671, 0.21, 0.585, 0.047)
  box(g, iron, -0.062, 0.279, -0.179, 0.719, 0.211, 0.276, 0.027)
  cyl(g, bone, -0.061, 0.369, -0.178, 0.1, 0.352, 'x')
  for (const s of sides) cyl(g, coal, -0.062 + 0.203 * s, 0.377, -0.172, 0.052, 0.093, 'x')
  box(g, iron, -0.061, 0.219, 0.096, 0.533, 0.027, 0.305, 0.013)
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 8; i++) {
      const x = i * 0.061 - 0.278,
        z = 0.009 + j * 0.066
      cyl(g, iron, x, 0.25, z, 0.014, 0.046)
      cyl(g, i === 7 ? red : i % 3 === 2 ? ochre : bone, x, 0.278, z, 0.026, 0.017)
    }
  const receipt = motion(g, 'paper feed', 'spin', -0.061, 0.38, -0.064)
  box(receipt, paper, 0, 0.111, 0, 0.304, 0.22, 0.008)
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 2; j++)
      box(
        receipt,
        j && i === 7 ? red : ink,
        j ? 0.083 : -0.061,
        0.025 + i * 0.022,
        0.005,
        j ? 0.077 : 0.075 + 0.01 * (i % 5),
        0.005,
        0.002
      )
  for (let i = 0; i < 3; i++) {
    const y = 0.068 + 0.122 * i
    cyl(g, paper, 0.454, y, -0.051, 0.065, 0.217, 'z')
    cyl(g, oak, 0.454, y, 0.059, 0.019, 0.009, 'z')
    cyl(g, iron, 0.454, y, 0.064, 0.013, 0.005, 'z')
  }
  wire(g, tin, 0.016, [
    [0.245, 0.111, 0.11],
    [0.304, 0.118, 0.159],
    [0.294, 0.199, 0.346],
    [0.012, 0.199, 0.346]
  ])
  cyl(g, wine, 0.069, 0.201, 0.346, 0.037, 0.185, 'x')
  return (_, a) => {
    receipt.scale.y = 0.21 + 0.79 * a
  }
}

function blotter(g: T.Group): Play {
  box(g, oak, -0.024, 0.042, -0.027, 0.814, 0.084, 0.518, 0.017)
  box(g, ink, -0.021, 0.091, -0.01, 0.673, 0.011, 0.383)
  box(g, '#afccdf', -0.023, 0.098, -0.009, 0.643, 0.005, 0.361)
  const press = motion(g, 'press', 'spin', -0.024, 0.103, -0.217)
  box(press, wine, 0, 0.044, 0.215, 0.745, 0.086, 0.437, 0.018)
  box(press, ink, 0, 0.001, 0.215, 0.682, 0.009, 0.406)
  wire(press, brass, 0.021, [
    [-0.112, 0.089, 0.411],
    [-0.113, 0.15, 0.5],
    [0, 0.151, 0.52],
    [0.113, 0.15, 0.5],
    [0.112, 0.089, 0.411]
  ])
  for (let i = 0; i < 3; i++) cyl(g, brass, -0.294 + 0.273 * i, 0.108, -0.232, 0.024, 0.102, 'x')
  for (let j = 0; j < 9; j++)
    for (let i = 0; i < 3; i++)
      box(g, ink, -0.19 + i * 0.178, 0.102, -0.158 + j * 0.036, 0.134 - 0.012 * (j % 3), 0.002, 0.007)
  cyl(g, ink, 0.498, 0.106, -0.121, 0.082, 0.212)
  cyl(g, brass, 0.498, 0.224, -0.121, 0.051, 0.056)
  for (let j = 0; j < 5; j++)
    box(g, j === 4 ? bone : ochre, -0.54, 0.013 + j * 0.026, 0.01, 0.188, 0.024, 0.399, 0.005).rotation.y = 0.038 * j
  return (_, a) => {
    press.rotation.x = -0.816 * a
  }
}

function routeBoard(g: T.Group): Play {
  for (const s of sides) {
    box(g, oak, s * 0.502, 0.283, -0.059, 0.061, 0.56, 0.071, 0.009)
    box(g, oak, s * 0.502, 0.037, -0.059, 0.101, 0.074, 0.462, 0.007)
  }
  box(g, sea, 0, 0.357, -0.111, 1.073, 0.447, 0.053, 0.015)
  for (let i = 0; i < 5; i++) {
    cyl(g, bone, -0.383 + i * 0.191, 0.482, -0.071, 0.031, 0.011, 'z')
    if (i < 4) box(g, bone, -0.283 + i * 0.191, 0.482, -0.071, 0.165, 0.013, 0.008)
  }
  const flap = motion(g, 'schedule', 'spin', 0, 0.285, 0.051)
  box(flap, iron, 0, 0, 0, 0.89, 0.217, 0.036, 0.009)
  label(flap, 'LAST BUS', paper, 0, 0, 0.019, 0.861, 0.198, wine)
  label(flap, 'EXTRA STOP', paper, 0, 0, -0.019, 0.861, 0.198, '#21684a').rotation.x = Math.PI
  for (const s of sides) cyl(g, brass, 0.466 * s, 0.285, 0.05, 0.034, 0.147, 'x')
  for (let i = 0; i < 6; i++)
    box(g, i % 2 ? paper : bone, 0.308, 0.014 + i * 0.028, 0.209, 0.232, 0.024, 0.182, 0.005).rotation.y = 0.023 * i
  plunger(g, ochre)
  return (_, a) => {
    flap.rotation.x = Math.PI * a
  }
}

function splicer(g: T.Group): Play {
  box(g, iron, 0, 0.069, -0.03, 1.088, 0.138, 0.442, 0.018)
  box(g, tin, -0.101, 0.244, -0.098, 0.649, 0.221, 0.138, 0.016)
  const reel = spool(g, -0.316, 0.318, -0.011, 0.232, tin)
  const leader = wire(g, coal, 0.012, [
    [-0.335, 0.546, -0.008],
    [-0.137, 0.505, -0.008],
    [0.127, 0.334, -0.008],
    [0.396, 0.235, -0.008]
  ])
  leader.scale.z = 1.85
  box(g, coal, 0.217, 0.268, 0.057, 0.394, 0.261, 0.134, 0.017)
  box(g, wine, 0.21, 0.267, 0.132, 0.317, 0.211, 0.017)
  const cell = motion(g, 'light box', 'on')
  luminous(cell, '#ffdd97', 0.21, 0.267, 0.141, 0.298, 0.196, 0.012)
  for (const y of [0.184, 0.35])
    for (let i = 0; i < 8; i++) box(g, coal, 0.087 + i * 0.035, y, 0.151, 0.017, 0.016, 0.007)
  box(g, iron, 0.153, 0.234, 0.15, 0.128, 0.053, 0.011).rotation.z = 0.242
  cyl(g, ink, 0.259, 0.271, 0.152, 0.039, 0.013, 'z')
  box(g, oak, 0.387, 0.126, 0.224, 0.081, 0.197, 0.048, 0.009)
  wire(g, brass, 0.016, [
    [0.386, 0.232, 0.219],
    [0.357, 0.17, 0.32],
    [0, 0.17, 0.34]
  ])
  cyl(g, red, 0.019, 0.17, 0.34, 0.032, 0.156, 'x')
  return (t, a) => {
    cell.visible = a > 0.32
    reel.rotation.z = -Math.min(t, 1.1) * 2.31
  }
}

function modem(g: T.Group): Play {
  box(g, bone, 0.218, 0.093, -0.022, 0.732, 0.186, 0.432, 0.03)
  box(g, iron, 0.218, 0.107, 0.195, 0.695, 0.109, 0.018, 0.008)
  for (let j = 0; j < 19; j++) box(g, iron, 0.008 + j * 0.025, 0.188, -0.108, 0.01, 0.007, 0.193)
  label(g, 'V.34', paper, 0.447, 0.109, 0.206, 0.131, 0.05, iron)
  const lights = Array.from({ length: 6 }, (_, i) => {
    const x = -0.068 + 0.073 * i
    cyl(g, coal, x, 0.113, 0.212, 0.023, 0.021, 'z')
    const led = motion(g, 'handshake ' + i, 'on', x, 0.113, 0.224)
    lamp(led, i < 2 ? amber : green, 0, 0, 0, 0.019)
    return led
  })
  box(g, ink, -0.383, 0.083, -0.042, 0.377, 0.166, 0.416, 0.035)
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 4; j++)
      box(g, i === 2 && j === 3 ? red : tin, -0.437 + i * 0.061, 0.176, -0.057 + j * 0.051, 0.044, 0.021, 0.036, 0.007)
  box(g, sea, -0.378, 0.205, -0.184, 0.417, 0.079, 0.096, 0.032)
  for (const s of sides) box(g, sea, -0.38 + s * 0.173, 0.219, -0.184, 0.096, 0.127, 0.141, 0.039)
  wire(g, iron, 0.01, [
    [-0.552, 0.175, -0.199],
    [-0.661, 0.051, -0.072],
    [-0.624, 0.028, 0.117],
    [-0.503, 0.052, 0.129]
  ])
  fingerSwitch(g, bone)
  return (t, a) => {
    lights.forEach((l, j) => {
      l.visible = a > j * 0.105 && (j < 3 || Math.cos(t * 9 + j * 2) > 0.05)
    })
  }
}

function rakingLight(g: T.Group): Play {
  box(g, ink, 0.121, 0.028, -0.036, 0.778, 0.056, 0.493, 0.006)
  box(g, oak, 0.119, 0.11, -0.031, 0.637, 0.113, 0.417, 0.021)
  for (let i = 0; i < 21; i++) {
    const x = -0.159 + 0.028 * i,
      y = 0.172 + 0.016 * Math.cos(1.4 * i)
    cyl(g, ochre, x, y, -0.025, 0.016, 0.338, 'z', 9)
  }
  cyl(g, tin, -0.456, 0.061, -0.085, 0.122, 0.122)
  cyl(g, iron, -0.456, 0.24, -0.085, 0.022, 0.342)
  cyl(g, iron, -0.456, 0.378, -0.085, 0.062, 0.103, 'z')
  const arm = motion(g, 'raking arm', 'spin', -0.456, 0.381, -0.085)
  box(arm, sea, 0.18, 0, 0, 0.381, 0.049, 0.08, 0.018)
  box(arm, iron, 0.396, -0.027, 0, 0.093, 0.146, 0.394, 0.017)
  const strip = motion(arm, 'worklight', 'on')
  luminous(strip, '#f6fff7', 0.401, -0.102, 0, 0.077, 0.014, 0.346)
  // A narrow moving reflection catches the high points of the ridges.
  const shine = motion(g, 'reflection', 'on')
  for (let i = 0; i < 21; i++)
    luminous(shine, '#fff5c4', -0.159 + 0.028 * i, 0.184 + 0.016 * Math.cos(1.4 * i), 0, 0.013, 0.011, 0.065)
  fingerSwitch(g, sea)
  return (t, a) => {
    arm.rotation.z = 0.35 - 0.51 * a + 0.093 * Math.sin(t * 2)
    strip.visible = shine.visible = a > 0.05
    shine.position.z = -0.03 + 0.118 * Math.sin(t * 2)
  }
}

function slate(g: T.Group): Play {
  for (const s of sides) {
    box(g, oak, s * 0.342, 0.054, -0.127, 0.078, 0.094, 0.43, 0.011)
    box(g, tin, s * 0.342, 0.17, -0.049, 0.044, 0.266, 0.045, 0.005).rotation.x = 0.52
  }
  box(g, coal, 0, 0.237, 0.056, 0.891, 0.35, 0.06, 0.012)
  for (let i = 0; i < 2; i++) box(g, bone, 0, 0.151 + i * 0.102, 0.088, 0.823, 0.006, 0.003)
  for (const x of [-0.111, 0.147]) box(g, bone, x, 0.151, 0.087, 0.005, 0.198, 0.003)
  label(g, 'SCENE     TAKE     ROLL', paper, 0, 0.203, 0.09, 0.757, 0.052)
  for (const [i, value] of ['13', '2', 'B'].entries())
    label(g, value, paper, -0.28 + i * 0.279, 0.103, 0.09, 0.111, 0.069)
  const clapper = motion(g, 'clapstick', 'spin', -0.418, 0.443, 0.056)
  box(clapper, coal, 0.418, 0, 0, 0.889, 0.061, 0.072, 0.006)
  for (let i = 0; i < 7; i++) {
    box(g, paper, -0.366 + i * 0.119, 0.384, 0.088, 0.059, 0.064, 0.005).rotation.z = 0.398
    box(clapper, paper, 0.052 + i * 0.119, 0, 0.037, 0.059, 0.059, 0.005).rotation.z = -0.398
  }
  cyl(g, tin, -0.413, 0.434, 0.061, 0.048, 0.086, 'z')
  cyl(g, iron, -0.413, 0.434, 0.109, 0.018, 0.019, 'z')
  for (const s of sides) {
    cyl(g, tin, 0.552 * s, 0.027, 0.054, 0.102, 0.054)
    cyl(g, iron, 0.552 * s, 0.059, 0.054, 0.092, 0.011)
    cyl(g, silver, 0.552 * s, 0.071, 0.054, 0.103, 0.013)
  }
  wire(g, brass, 0.012, [
    [0.379, 0.31, 0.084],
    [0.374, 0.268, 0.28],
    [0.202, 0.163, 0.341],
    [0, 0.169, 0.35]
  ])
  cyl(g, red, 0.05, 0.169, 0.35, 0.024, 0.152, 'x')
  return (t, a) => {
    clapper.rotation.z = 0.148 * (1 - a) + Math.sin(t * 28) * 0.014 * a * Math.exp(-t * 2.6)
  }
}

function balance(g: T.Group): Play {
  box(g, wine, 0, 0.071, -0.031, 0.742, 0.141, 0.38, 0.029)
  cyl(g, brass, 0, 0.174, -0.03, 0.094, 0.073)
  cyl(g, brass, 0, 0.336, -0.03, 0.029, 0.308)
  cyl(g, iron, 0, 0.463, -0.031, 0.065, 0.107, 'z')
  const cross = motion(g, 'crossbar', 'spin', 0, 0.463, -0.031)
  box(cross, brass, 0, 0, 0, 0.829, 0.036, 0.041, 0.011)
  box(cross, red, 0, 0.053, 0, 0.009, 0.106, 0.017)
  cyl(g, brass, 0, 0.463, 0.041, 0.037, 0.036, 'z')
  const pans = sides.map((s) => {
    const pan = motion(cross, 'pan', 'spin', 0.377 * s, 0, 0)
    for (const z of sides)
      wire(pan, tin, 0.004, [
        [0, 0, 0],
        [s * 0.076, -0.093, z * 0.067],
        [s * 0.104, -0.198, z * 0.107]
      ])
    wire(pan, tin, 0.004, [
      [0, 0, 0],
      [-s * 0.082, -0.109, 0],
      [-s * 0.137, -0.199, 0]
    ])
    cyl(pan, brass, 0, -0.209, 0, 0.173, 0.026)
    if (s < 0) {
      for (let i = 0; i < 4; i++) {
        box(pan, i === 3 ? bone : paper, 0, -0.191 + 0.012 * i, 0, 0.244, 0.01, 0.153).rotation.y = i * 0.081
      }
      cyl(pan, wine, 0, -0.147, 0, 0.023, 0.009)
    } else {
      cyl(pan, ochre, 0, -0.139, 0, 0.062, 0.114)
      cyl(pan, brass, 0, -0.071, 0, 0.031, 0.026)
    }
    return pan
  })
  for (let j = 0; j < 4; j++) {
    cyl(g, brass, -0.446 - 0.069 * j, 0.043 - 0.004 * j, 0.221, 0.028, 0.086 - 0.008 * j)
    cyl(g, iron, -0.446 - 0.069 * j, 0.096 - 0.008 * j, 0.221, 0.013, 0.029)
  }
  box(g, oak, 0.502, 0.039, 0.21, 0.297, 0.078, 0.127, 0.009)
  for (let i = 0; i < 5; i++)
    box(g, i === 0 ? ochre : paper, 0.493, 0.084, 0.169 + i * 0.017, 0.212, 0.127, 0.008).rotation.x = 0.077 * i
  plunger(g, brass)
  return (t, a) => {
    cross.rotation.z = a * (0.119 + 0.041 * Math.sin(t * 8) * Math.exp(-t * 1.5))
    for (const pan of pans) pan.rotation.z = -cross.rotation.z
  }
}

function buoy(g: T.Group): Play {
  box(g, sea, 0, 0.086, -0.041, 0.982, 0.169, 0.482, 0.023)
  box(g, '#50888c', 0, 0.173, -0.041, 0.914, 0.011, 0.411, 0.005)
  for (let j = 0; j < 9; j++) {
    const x = -0.374 + j * 0.087
    box(g, bone, x, 0.182, 0.033 * Math.sin(j * 0.7) - 0.024, 0.054, 0.008, 0.009).rotation.y =
      -0.26 * Math.cos(j * 0.7)
  }
  for (const s of sides) {
    const x = s * 0.227
    const paint = s < 0 ? red : '#217351'
    cyl(g, iron, x, 0.193, -0.142 * s - 0.042, 0.104, 0.04)
    cyl(g, paint, x, 0.238, -0.142 * s - 0.042, 0.09, 0.076)
    cyl(g, bone, x, 0.27, -0.142 * s - 0.042, 0.092, 0.021)
    for (let j = 0; j < 4; j++) {
      const a = (tau * j) / 4
      wire(g, paint, 0.009, [
        [x + 0.083 * Math.cos(a), 0.277, -0.142 * s - 0.042 + 0.083 * Math.sin(a)],
        [x + 0.042 * Math.cos(a), 0.419, -0.142 * s - 0.042 + 0.042 * Math.sin(a)]
      ])
    }
    cyl(g, paint, x, 0.429, -0.142 * s - 0.042, 0.064, 0.029)
    cyl(g, iron, x, 0.472, -0.142 * s - 0.042, 0.043, 0.072)
    cyl(g, paint, x, 0.519, -0.142 * s - 0.042, 0.057, 0.026)
  }
  const flash = motion(g, 'starboard', 'on')
  lamp(flash, '#49ff9c', 0.227, 0.473, -0.184, 0.062)
  for (let i = 0; i < 3; i++) ring(g, ochre, 0.556, 0.018 + i * 0.03, 0.153, 0.105, 0.015).rotation.x = Math.PI / 2
  plunger(g, '#348563')
  return (t, a) => {
    flash.visible = a > 0 && t % 1.54 < 1.02
  }
}

function seismograph(g: T.Group): Play {
  box(g, sea, 0, 0.055, -0.036, 1.049, 0.11, 0.56, 0.021)
  for (const s of sides) {
    box(g, iron, s * 0.311, 0.221, -0.072, 0.062, 0.371, 0.164, 0.019)
    cyl(g, tin, s * 0.332, 0.343, -0.076, 0.051, 0.154, 'x')
  }
  const drum = motion(g, 'drum', 'spin', 0, 0.343, -0.076)
  cyl(drum, paper, 0, 0, 0, 0.213, 0.531, 'x', 48)
  for (const s of sides) cyl(drum, tin, s * 0.252, 0, 0, 0.223, 0.034, 'x', 48)
  for (let i = -4; i <= 4; i++) ring(drum, '#b9827a', i * 0.048, 0, 0, 0.214, 0.0015).rotation.y = Math.PI / 2
  const pen = motion(g, 'stylus', 'spin', 0, 0.302, 0.229)
  cyl(pen, iron, 0, 0, -0.042, 0.009, 0.095, 'z')
  cyl(g, tin, 0, 0.302, 0.227, 0.018, 0.691, 'x')
  for (const s of sides) box(g, iron, s * 0.349, 0.205, 0.228, 0.026, 0.214, 0.039, 0.007)
  const trace = motion(drum, 'trace', 'on')
  const points: V[] = []
  for (let i = 0; i <= 96; i++) {
    const a = (tau * i) / 96
    points.push([(0.026 + 0.066 * Math.cos(a * 4) ** 4) * Math.sin(i * 1.48), 0.217 * Math.sin(a), 0.217 * Math.cos(a)])
  }
  wire(trace, ink, 0.004, points)
  for (let i = 0; i < 3; i++) cyl(g, ochre, 0.439, 0.194, 0.074 - i * 0.089, 0.029, 0.184)
  fingerSwitch(g, amber)
  return (t, a) => {
    drum.rotation.x = -t * 0.47
    trace.visible = a > 0
    pen.position.x = 0.059 * Math.sin(t * 10.64)
  }
}

function cider(g: T.Group): Play {
  box(g, oak, -0.064, 0.064, -0.062, 0.713, 0.129, 0.461, 0.012)
  for (const s of sides) {
    box(g, sea, -0.064 + s * 0.286, 0.239, -0.062, 0.061, 0.275, 0.371, 0.016)
    box(g, oak, -0.064 + s * 0.29, 0.385, -0.062, 0.035, 0.21, 0.39).rotation.z = -s * 0.23
    box(g, oak, -0.064, 0.398, -0.062 + s * 0.183, 0.618, 0.207, 0.031).rotation.x = s * 0.269
    cyl(g, brass, -0.347, 0.395, -0.061 + s * 0.188, 0.012, 0.073, 'z')
  }
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 3; j++) {
      const x = -0.274 + i * 0.134,
        z = -0.19 + j * 0.128,
        y = 0.479 + 0.023 * Math.sin(i + j)
      const apple = new T.Mesh(
        new T.SphereGeometry(0.063, 12, 8),
        new T.MeshStandardMaterial({ color: (i + j) % 3 ? red : '#9eaa46' })
      )
      apple.position.set(x, y, z)
      apple.userData.batch = 'solid'
      g.add(apple)
      cyl(g, oak, x, y + 0.067, z, 0.006, 0.029, 'y', 6)
    }
  cyl(g, tin, -0.064, 0.249, -0.051, 0.064, 0.527, 'x')
  cyl(g, iron, -0.064, 0.251, 0.092, 0.031, 0.162, 'z')
  cyl(g, tin, -0.064, 0.249, 0.061, 0.078, 0.04, 'z')
  for (const side of sides) {
    cyl(g, brass, -0.064 + side * 0.322, 0.249, -0.051, 0.061, 0.04, 'x')
    cyl(g, iron, -0.064 + side * 0.345, 0.249, -0.051, 0.022, 0.019, 'x', 6)
  }
  const wheel = motion(g, 'crank', 'spin', -0.064, 0.251, 0.164)
  ring(wheel, iron, 0, 0, 0, 0.171, 0.019)
  for (let j = 0; j < 3; j++) box(wheel, sea, 0, 0, 0, 0.026, 0.337, 0.019).rotation.z = (j * Math.PI) / 3
  cyl(wheel, brass, 0, 0, 0, 0.044, 0.083, 'z')
  cyl(wheel, oak, 0.149, 0, 0.103, 0.024, 0.189, 'z')
  for (const x of [0.418, 0.584]) {
    cyl(g, '#976027', x, 0.118, -0.122, 0.074, 0.236)
    cyl(g, bone, x, 0.117, -0.122, 0.075, 0.097)
    cyl(g, oak, x, 0.242, -0.122, 0.038, 0.042)
  }
  return (t) => {
    wheel.rotation.z = t * 2.46
  }
}

function oscilloscope(g: T.Group): Play {
  box(g, silver, 0, 0.264, -0.033, 1.069, 0.527, 0.483, 0.047)
  box(g, iron, -0.079, 0.287, 0.211, 0.819, 0.409, 0.034, 0.026)
  box(g, coal, -0.079, 0.284, 0.236, 0.753, 0.338, 0.029, 0.013)
  for (let j = 0; j < 7; j++) box(g, sea, -0.079, 0.151 + j * 0.044, 0.253, 0.683, 0.003, 0.004)
  for (let j = 0; j < 16; j++) box(g, sea, -0.407 + j * 0.044, 0.284, 0.253, 0.003, 0.277, 0.004)
  const waves = sides.map((s) => {
    const wave = motion(g, 'pulse', 'spin', -0.079, 0.283, 0.26 + s * 0.001)
    for (let i = 0; i < 64; i++) {
      const x = -0.316 + 0.01 * i
      const v = 0.089 * Math.exp(-((x / 0.053) ** 2)) - 0.034 * Math.exp(-(((x - 0.06) / 0.052) ** 2))
      luminous(wave, s > 0 ? '#66f8de' : amber, x, v, 0, 0.009, 0.013, 0.006)
    }
    return wave
  })
  for (let i = 0; i < 4; i++) {
    const y = 0.111 + i * 0.102
    cyl(g, iron, 0.421, y, 0.223, 0.041, 0.042, 'z')
    cyl(g, tin, 0.421, y, 0.252, 0.034, 0.026, 'z')
    box(g, coal, 0.42, y + 0.009, 0.266, 0.007, 0.032, 0.004).rotation.z = -0.26 * i
  }
  wire(g, sea, 0.009, [
    [0.429, 0.111, 0.261],
    [0.532, 0.045, 0.323],
    [0.612, 0.032, 0.126],
    [0.514, 0.106, -0.13]
  ])
  rocker(g, amber)
  return (t, a) =>
    waves.forEach((w, i) => {
      w.position.x = -0.079 + sides[i] * (0.011 + 0.034 * a)
      w.position.y = 0.283 + sides[i] * 0.045 * a + (1 - a) * 0.011 * Math.sin(t * 5 + i)
    })
}

// The tools move with the local use animation and come to rest on release.
function relief(g: T.Group): Play {
  const stone = '#c0ae94'
  box(g, stone, 0, 0.17, -0.016, 0.73, 0.34, 0.259, 0.032)
  for (const side of sides) {
    box(g, bone, side * 0.133, 0.2, 0.112, 0.33, 0.058, 0.048, 0.013).rotation.z = side * 0.44
    box(g, bone, side * 0.269, 0.213, 0.112, 0.14, 0.044, 0.048, 0.012).rotation.z = side * 1.25
  }
  const chisel = motion(g, 'chisel', 'spin', 0.278, 0.283, 0.133)
  cyl(chisel, tin, 0, 0.069, 0, 0.019, 0.138)
  cyl(chisel, oak, 0, 0.19, 0, 0.034, 0.141)
  cyl(chisel, brass, 0, 0.128, 0, 0.037, 0.021)
  box(g, oak, -0.483, 0.055, 0, 0.094, 0.11, 0.36, 0.016)
  cyl(g, iron, -0.483, 0.072, -0.079, 0.027, 0.251, 'x')
  fingerSwitch(g, brass)
  return (t, a) => {
    chisel.rotation.z = -0.82 + 0.35 * a
    chisel.position.y = 0.283 + 0.037 * a * Math.abs(Math.sin(t * 7))
  }
}

function iceLantern(g: T.Group): Play {
  cyl(g, iron, 0, 0.033, -0.04, 0.249, 0.066)
  for (let i = 0; i < 12; i++) {
    const a = tau * i / 12
    const side = group(g, 0, 0, -0.04)
    side.rotation.y = a
    const h = 0.36 + Math.cos(a * 5) * 0.026
    box(side, i % 2 ? '#9ac3d6' : '#cfdfef', 0, 0.066 + h / 2, 0.185, 0.085, h, 0.054, 0.017)
  }
  const wick = motion(g, 'lantern flame', 'on', 0, 0.194, -0.04)
  lamp(wick, '#ffd994', 0, 0, 0, 0.116)
  for (const s of sides) {
    cyl(g, tin, s * 0.421, 0.091, 0, 0.098, 0.182)
    cyl(g, iron, s * 0.421, 0.19, 0, 0.063, 0.029)
  }
  rocker(g, amber)
  return (t, a) => {
    wick.visible = a > 0
    wick.scale.y = 1 + a * (0.67 + 0.11 * Math.cos(t * 13))
  }
}

function rootScanner(g: T.Group): Play {
  box(g, silver, 0, 0.052, -0.043, 0.8, 0.104, 0.34, 0.024)
  box(g, sea, 0, 0.238, -0.064, 0.49, 0.274, 0.082, 0.014)
  for (let i = -3; i <= 3; i++) {
    box(g, bone, 0.028 * i, 0.251, -0.018, 0.009, 0.217, 0.01).rotation.z = 0.081 * i
    box(g, '#7eb458', 0.021 * i, 0.421, -0.05, 0.041, 0.162, 0.067, 0.019).rotation.z = -i * 0.29
  }
  for (const s of sides) cyl(g, tin, s * 0.313, 0.271, 0.038, 0.017, 0.34)
  const rail = motion(g, 'scan rail', 'spin', 0, 0.146, 0.038)
  box(rail, iron, 0, 0, 0, 0.73, 0.052, 0.058, 0.012)
  luminous(rail, green, 0, 0, 0.031, 0.534, 0.009, 0.007)
  rocker(g, green)
  return (t, a) => { rail.position.y = 0.146 + 0.233 * a * (0.5 - 0.5 * Math.cos(3.14 * t)) }
}

function cueLamp(g: T.Group): Play {
  box(g, iron, 0, 0.214, -0.096, 0.784, 0.428, 0.257, 0.036)
  const go = motion(g, 'next cue', 'on')
  for (const s of sides) {
    cyl(g, coal, s * 0.182, 0.235, 0.071, 0.152, 0.116, 'z')
    cyl(g, s < 0 ? wine : sea, s * 0.182, 0.235, 0.127, 0.132, 0.02, 'z')
  }
  lamp(go, green, 0.182, 0.235, 0.103, 0.124)
  wire(g, silver, 0.017, [[-0.155, 0.41, -0.095], [-0.155, 0.508, -0.095], [0.155, 0.508, -0.095], [0.155, 0.41, -0.095]])
  rocker(g, green)
  return (_, a) => { go.visible = a > 0.2 }
}

// Each guest brings the tool that can settle their part of the story.
// Width only changes the support, never the size of a handheld tool.
const setups: Record<JourneyId, [Bench, string, number, Builder]> = {
  'old-gate': ['trestle', oak, 1.43, relief],
  'northern-lights': ['folding', sea, 1.28, iceLantern],
  'star-deck': ['pedestal', iron, 1.37, rootScanner],
  'concert-stage': ['cart', wine, 1.27, cueLamp],
  kitchen: ['cart', sea, 1.41, kettle],
  workshop: ['folding', silver, 1.28, pannier],
  observatory: ['trestle', wine, 1.36, safeLight],
  'record-shop': ['drawer', '#613e32', 1.38, cassette],
  retrofutura: ['pedestal', sea, 1.22, punch],
  'datacenter-1970s': ['cart', '#677587', 1.25, addingMachine],
  'museum-1960s': ['drawer', oak, 1.41, blotter],
  'museum-1970s': ['trestle', '#ab633b', 1.36, routeBoard],
  'museum-1980s': ['folding', iron, 1.27, splicer],
  'museum-1990s': ['cart', bone, 1.48, modem],
  'gaussian-workshop': ['pedestal', silver, 1.23, rakingLight],
  none: ['folding', '#7e5331', 1.46, slate],
  'cinder-gate': ['drawer', '#955234', 1.47, balance],
  tidewatch: ['pedestal', '#b34b31', 1.41, buoy],
  'aurora-post': ['folding', '#677780', 1.27, seismograph],
  'storm-orchard': ['trestle', '#995e36', 1.47, cider],
  'star-ferry': ['pedestal', iron, 1.37, oscilloscope]
}

export function guestProp(k: Kit, id: JourneyId, at: V) {
  const root = k.add(new T.Group(), at)
  root.name = 'guest-prop-' + id
  const bench = group(root, 0, 0.82, 0)
  const [style, finish, width, build] = setups[id]
  furniture(bench, style, finish, width)
  const play = build(bench)
  assemble(root)
  // The grain is in metres, even on the moving pieces. One repeatable
  // surface texture per bench keeps tiny bolts and fields of enamel in scale.
  const grain = new Uint8Array(64 * 64 * 4)
  let seed = 143
  for (let i = 0; i < grain.length; i += 4) {
    seed = Math.imul(16807, seed) >>> 0
    const shade = 226 + (seed >>> 27) * 0.9
    grain.set([shade, shade, shade, 255], i)
  }
  const finishMap = new T.DataTexture(grain, 64, 64)
  finishMap.wrapS = finishMap.wrapT = T.RepeatWrapping
  finishMap.magFilter = T.LinearFilter
  finishMap.minFilter = T.LinearMipmapLinearFilter
  finishMap.generateMipmaps = true
  finishMap.needsUpdate = true
  k.cleanup.push(() => finishMap.dispose())
  root.traverse((n) => {
    if (!(n instanceof T.Mesh)) return
    if (n.material.map instanceof T.CanvasTexture) {
      const map = n.material.map
      k.cleanup.push(() => map.dispose())
    }
    if (!(n.material instanceof T.MeshStandardMaterial)) return
    const { normal, color, position } = n.geometry.attributes
    // Keep downward-facing surfaces and the undersides of shelves shaded
    // under flat image lighting. More roughness on wooden furniture.
    const uv = new T.BufferAttribute(new Float32Array(color.count * 2), 2)
    for (let i = 0; i < color.count; i++) {
      const u = Math.abs(normal.getX(i)) > 0.67 ? position.getZ(i) : position.getX(i)
      const v = Math.abs(normal.getY(i)) > 0.67 ? position.getZ(i) : position.getY(i)
      uv.setXY(i, u * 5, v * 5)
      const shade = (0.88 + 0.12 * normal.getY(i)) * (0.985 + 0.015 * Math.sin(187 * position.getY(i)))
      color.setXYZ(i, color.getX(i) * shade, color.getY(i) * shade, color.getZ(i) * shade)
    }
    n.geometry.setAttribute('uv', uv)
    n.material.map = n.material.bumpMap = finishMap
    n.material.bumpScale = 0.0019
    if (n.parent?.userData.drive?.id === 'steam') {
      n.material.transparent = true
      n.material.opacity = 0.33
      n.material.depthWrite = false
    } else n.castShadow = n.receiveShadow = true
    n.material.color.setScalar(1.05)
    n.material.roughness = style === 'drawer' || style === 'trestle' ? 0.67 : 0.45
    n.material.metalness = style === 'pedestal' ? 0.32 : 0.13
  })
  k.shadow([at[0], at[1] + 0.013, at[2]], width * 1.62, 1.22)
  // Use a local time origin so inspecting a tool after a long walk still
  // plays the entire operation. A second run always starts with the tool reset.
  let start: number | undefined
  play(0, 0)
  return (t: number, active: boolean) => {
    if (!active && start === undefined) return
    start = active ? (start ?? t) : undefined
    const elapsed = start === undefined ? 0 : Math.max(0, t - start)
    play(elapsed, T.MathUtils.smoothstep(elapsed, 0, 0.72))
  }
}
