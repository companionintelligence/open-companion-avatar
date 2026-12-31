import { Color, MathUtils } from 'three'
import type { Recipe } from './types'
import { blend, type Fabric, type Point, type Profile } from './tailor'
import type { Rig } from './bodyRig'

const ink = new Color('#202031')
const pearl = new Color('#ffefd8')
const gold = new Color('#f9bf61')

function chestPatch(details: Fabric, rig: Rig, main: Color, edge: Color) {
  const { wide: w, thick: d, thorax } = rig
  const x = 0.082 * w,
    y = 1.192,
    z = 0.128 * d
  // A four-point compass rose in a raised, inset enamel roundel.
  const anchor: Point = [x, y, z]
  details.loft(
    ink,
    thorax,
    [
      [-0.036, 0.031],
      [-0.009, 0.036],
      [-0.003, 0.036, 0.036, 0, 0, edge],
      [0, 0.035, 0.035, 0, 0, edge],
      [0.001, 0.031, 0.031, 0, 0, edge],
      [0.002, 0.029, 0.029, 0, 0, main],
      [0.003, 0.025, 0.025, 0, 0, main]
    ],
    { origin: anchor, along: [0.22, 0, 1], front: [0, 1, 0], count: 20 }
  )
  for (const sign of [1, -1]) {
    details.loft(
      pearl,
      thorax,
      [
        [0, 0.009, 0.002],
        [0.006, 0.006, 0.002],
        [0.023, 0.0006, 0.0006]
      ],
      {
        origin: [x, y, z + 0.005],
        along: [0, sign, 0],
        front: [0.22, 0, 1],
        count: 8
      }
    )
    details.loft(
      pearl,
      thorax,
      [
        [0, 0.008, 0.002],
        [0.005, 0.005, 0.002],
        [0.017, 0.0007, 0.0007]
      ],
      {
        origin: [x, y, z + 0.005],
        along: [sign, 0, -0.22 * sign],
        front: [0.22, 0, 1],
        count: 8
      }
    )
  }
}

export function garments(top: Fabric, details: Fabric, rig: Rig, r: Recipe) {
  const { wide: w, thick: d, hips, spine, chest, thorax, shoulderX, shoulderY, elbowX, wristX } = rig
  const c = new Color(r.top),
    a = new Color(r.accent)
  const shade = c.clone().multiplyScalar(0.47)
  const dark = new Color(r.bottom).lerp(ink, 0.42)
  const edge = r.outfit === 'tunic' ? gold : a
  const hoodie = r.outfit === 'hoodie',
    jacket = r.outfit === 'jacket',
    flight = r.outfit === 'flight',
    tunic = r.outfit === 'tunic'
  const trim = hoodie ? c.clone().multiplyScalar(0.7) : jacket ? shade : edge
  const torso = blend(hips, (p) => p.y, [spine, 0.945, 0.054], [chest, 1.065, 0.061], [thorax, 1.18, 0.054])
  // The flared hem follows the nearer thigh with the centre anchored
  // to the pelvis. Use the identical falloff on the contrasting trim.
  const jacketWeight: typeof torso = (p) => {
    if (!tunic || p.y >= 0.857) return torso(p)
    const leg = rig.sides[p.x > 0 ? 0 : 1].thigh
    const influence =
      0.74 * (1 - MathUtils.smoothstep(p.y, 0.702, 0.857)) * MathUtils.smoothstep(Math.abs(p.x), 0, 0.09 * w)
    return [hips, leg, influence]
  }
  const bodyRows: Profile[] = tunic
    ? [
        [0.698, 0.236, 0.161],
        [0.706, 0.238, 0.163],
        [0.724, 0.232, 0.16],
        [0.809, 0.211, 0.146],
        [0.883, 0.181, 0.129],
        [0.946, 0.161, 0.112]
      ]
    : [
        [0.823, 0.175, 0.124],
        [0.845, 0.184, 0.128],
        [0.875, 0.186, 0.132],
        [0.89, 0.198, 0.137],
        [0.914, 0.198, 0.135],
        [0.97, hoodie ? 0.193 : 0.18, hoodie ? 0.137 : 0.125]
      ]
  bodyRows.push(
    [1.04, hoodie ? 0.19 : 0.175, hoodie ? 0.132 : 0.121],
    [1.11, 0.182, 0.129],
    [1.18, 0.191, 0.134],
    [1.24, 0.203, 0.127],
    [1.282, 0.204, 0.112],
    [1.313, 0.188, 0.097],
    [1.337, 0.109, 0.079],
    [1.34, 0.055, 0.058]
  )
  const scaled = (profile: Profile[]): Profile[] =>
    profile.map(([at, rx, rz = rx, z = 0, x = 0, tint]) => [at, rx * w, rz * d, z * d, x * w, tint])
  top.loft(c, jacketWeight, scaled(bodyRows), { count: 36 })
  const hem = tunic ? 0.698 : 0.823
  const band = (y: number, rx: number, rz: number, color: Color, thickness: number, delta = 0) => {
    const h = Math.min(0.003, thickness * 0.25)
    details.loft(
      color,
      jacketWeight,
      scaled([
        [y, rx, rz],
        [y + h, rx + 0.003, rz + 0.003],
        [y + thickness - h, rx + 0.003 + delta, rz + 0.003 + delta],
        [y + thickness, rx + delta, rz + delta]
      ]),
      { count: 36 }
    )
  }
  if (tunic) {
    band(hem, 0.237, 0.162, edge, 0.018, -0.002)
    band(hem + 0.03, 0.234, 0.16, edge, 0.006, -0.001)
    // A wrap front, trimmed on both edges, tied under a rolled sash.
    for (const sign of [-1, 1]) {
      const length = sign === 1 ? 1.139 : 0.969
      const x = (y: number) => (0.107 - (1.313 - y) * 0.624) * sign
      const points = [1.313, 1.282, 1.24, 1.18, ...(length < 1.09 ? [1.11, 1.04] : []), length]
      const rows: Profile[] = []
      for (const y of points) {
        const section = bodyRows.find((s) => Math.abs(s[0] - y) < 0.002)
        const z = (section?.[2] ?? (y > 1.1 ? 0.132 : 0.118)) * Math.sqrt(1 - (x(y) / (section?.[1] ?? 0.168)) ** 2)
        rows.unshift([y, 0.022 * w, 0.01, z * d + 0.002, x(y) * w])
      }
      details.loft(shade, jacketWeight, rows, { power: 0.54, count: 12 })
      details.loft(
        edge,
        jacketWeight,
        rows.map(([y, , , z, x]) => [y, 0.004, 0.004, z! + 0.009, x!]),
        { count: 8 }
      )
    }
    details.ellipsoid(gold, jacketWeight, [0, 1.144, 0.143 * d], [0.029, 0.031, 0.009], 16)
    details.ellipsoid(c, jacketWeight, [0, 1.144, 0.151 * d], [0.021, 0.024, 0.008], 16)
    details.ellipsoid(edge, jacketWeight, [0, 1.144, 0.157 * d], [0.007, 0.016, 0.004])
    band(0.895, 0.185, 0.131, shade, 0.07, -0.008)
    band(0.909, 0.184, 0.132, a, 0.042, -0.003)
    details.pipe(gold, spine, [-0.022, 0.93, 0.134 * d], [0.022, 0.93, 0.134 * d], 0.027, 0.009, 0.44)
    details.ellipsoid(dark, spine, [0, 0.93, 0.144 * d], [0.011, 0.013, 0.004])
  } else {
    band(hem, 0.183, 0.128, trim, 0.056, 0.007)
    if (!hoodie) band(hem + 0.018, 0.193, 0.137, jacket ? pearl : dark, 0.01)
  }

  if (hoodie) {
    // Draped hood with a lowered front rim and a raised back roll.
    const roll: Profile[] = [
      [1.156, 0.073, 0.038, -0.123],
      [1.19, 0.13, 0.057, -0.113],
      [1.244, 0.164, 0.076, -0.091],
      [1.299, 0.176, 0.099, -0.07],
      [1.352, 0.147, 0.119, -0.043],
      [1.383, 0.12, 0.087, -0.046],
      [1.39, 0.091, 0.064, -0.04]
    ]
    details.loft(c, thorax, scaled(roll))
    details.loft(
      trim,
      thorax,
      scaled([
        [1.287, 0.114, 0.116],
        [1.308, 0.141, 0.125],
        [1.335, 0.14, 0.121],
        [1.358, 0.116, 0.096],
        [1.36, 0.078, 0.077]
      ])
    )
    for (const sign of [1, -1]) {
      const x = 0.043 * w * sign
      details.ellipsoid(ink, thorax, [x, 1.317, 0.117 * d], [0.012, 0.012, 0.007])
      const end = 1.14 + 0.016 * sign
      details.pipe(pearl, jacketWeight, [x, 1.318, 0.123 * d], [x * 1.26, end, 0.137 * d], 0.005)
      details.pipe(a, jacketWeight, [x * 1.26, end + 0.009, 0.137 * d], [x * 1.28, end - 0.018, 0.137 * d], 0.007)
    }
    // Kangaroo pocket, with bound diagonal openings.
    details.loft(
      c.clone().multiplyScalar(0.86),
      jacketWeight,
      scaled([
        [0.896, 0.117, 0.035, 0.105],
        [0.908, 0.124, 0.035, 0.109],
        [0.951, 0.12, 0.036, 0.11],
        [1.032, 0.073, 0.028, 0.116],
        [1.052, 0.071, 0.027, 0.114],
        [1.056, 0.063, 0.025, 0.111]
      ]),
      { power: 0.58 }
    )
    for (const sign of [1, -1]) {
      details.pipe(
        trim,
        jacketWeight,
        [sign * 0.113 * w, 0.939, 0.121 * d],
        [sign * 0.059 * w, 1.033, 0.136 * d],
        0.009
      )
    }
    details.pipe(a, jacketWeight, [-0.023, 1.044, 0.146 * d], [0.023, 1.044, 0.146 * d], 0.006, 0.004, 0.48)
  } else if (!tunic) {
    const zip = bodyRows.filter((row) => row[0] <= 1.313)
    const tape = (color: Color, width: number, offset: number) => {
      details.loft(
        color,
        jacketWeight,
        zip.map(([at, , z]) => [at, width, 0.006, z! * d + offset]),
        { power: 0.47, count: 12 }
      )
    }
    tape(jacket ? shade : dark, jacket ? 0.021 : 0.014, 0.001)
    if (flight) {
      tape(pearl, 0.003, 0.006)
      details.pipe(gold, thorax, [0, 1.239, 0.14 * d], [0, 1.282, 0.128 * d], 0.009, 0.004, 0.58)
      // Pressurised collar and equipment straps.
      details.loft(
        dark,
        thorax,
        scaled([
          [1.295, 0.113, 0.116],
          [1.323, 0.116, 0.118],
          [1.365, 0.103, 0.102],
          [1.369, 0.092, 0.091]
        ])
      )
      details.loft(
        edge,
        thorax,
        scaled([
          [1.328, 0.116, 0.118],
          [1.342, 0.114, 0.114]
        ])
      )
      band(0.898, 0.2, 0.14, dark, 0.033, -0.001)
      details.pipe(a, spine, [-0.03, 0.914, 0.145 * d], [0.03, 0.914, 0.145 * d], 0.02, 0.008, 0.47)
      for (const sign of [-1, 1]) {
        const sx = sign * w
        details.loft(
          shade,
          jacketWeight,
          [
            [0.886, 0.042, 0.025, 0.109 * d, 0.128 * sx],
            [0.9, 0.046, 0.03, 0.117 * d, 0.128 * sx],
            [0.943, 0.046, 0.032, 0.117 * d, 0.128 * sx],
            [0.959, 0.042, 0.025, 0.113 * d, 0.128 * sx]
          ],
          { power: 0.52, count: 16 }
        )
        details.pipe(a, jacketWeight, [0.109 * sx, 0.94, 0.151 * d], [0.145 * sx, 0.94, 0.151 * d], 0.005, 0.004)
      }
      for (let i = 0; i < 3; i++)
        details.pipe(
          i === 0 ? a : pearl,
          thorax,
          [-0.1 * w, 1.214 - i * 0.016, 0.111 * d],
          [-0.049 * w, 1.214 - i * 0.016, 0.133 * d],
          0.005
        )
    } else {
      // Contrasting varsity collar, snap fasteners and welt pockets.
      details.loft(
        trim,
        thorax,
        scaled([
          [1.29, 0.125, 0.117],
          [1.311, 0.131, 0.12],
          [1.346, 0.103, 0.104],
          [1.353, 0.093, 0.09]
        ])
      )
      for (const sign of [-1, 1]) {
        const x = sign * w
        details.pipe(
          shade,
          jacketWeight,
          [0.086 * x, 1.032, 0.11 * d],
          [0.152 * x, 0.905, 0.094 * d],
          0.018,
          0.012,
          0.58
        )
        details.pipe(a, jacketWeight, [0.086 * x, 1.032, 0.121 * d], [0.152 * x, 0.905, 0.106 * d], 0.005)
        details.pipe(pearl, thorax, [0, 1.268, 0.126 * d], [0.092 * x, 1.329, 0.094 * d], 0.011, 0.007)
      }
      for (const [at, , z] of [zip[1], zip[4], zip[6], zip[7], zip[8], zip[9]]) {
        details.ellipsoid(pearl, jacketWeight, [0, at, z! * d + 0.008], [0.009, 0.009, 0.005])
      }
    }
    chestPatch(details, rig, dark, a)
  }

  for (const { sign, collar, arm, forearm, hand } of rig.sides) {
    const joint = blend(
      collar,
      (p) => Math.abs(p.x),
      [arm, shoulderX, 0.059],
      [forearm, elbowX, 0.06],
      [hand, wristX, 0.024]
    )
    const elbow = elbowX - shoulderX,
      cuff = wristX - shoulderX - 0.015
    const origin: Point = [shoulderX * sign, shoulderY, 0],
      along: Point = [sign, 0, 0]
    const sleeve = (part: Fabric, color: Color, rows: Profile[]) =>
      part.loft(
        color,
        joint,
        rows.map(([t, r]) => [t, r * d]),
        { origin, along, count: 20 }
      )
    const main = jacket ? a : c
    sleeve(top, main, [
      [-0.085, 0.051],
      [-0.058, 0.062],
      [-0.032, 0.074],
      [-0.011, 0.079],
      [0.014, 0.081],
      [0.042, 0.079],
      [0.086, 0.077],
      [0.137, 0.071],
      [0.2, 0.063],
      [elbow - 0.02, 0.064],
      [elbow, 0.065],
      [elbow + 0.024, 0.064],
      [0.326, 0.063],
      [0.382, 0.059],
      [cuff - 0.053, 0.055],
      [cuff - 0.036, 0.054],
      [cuff - 0.018, 0.045],
      [cuff, 0.04]
    ])
    if (hoodie) {
      sleeve(details, a, [
        [cuff - 0.021, 0.054],
        [cuff - 0.012, 0.054]
      ])
      sleeve(details, trim, [
        [0.084, 0.079],
        [0.134, 0.076]
      ])
      sleeve(details, a, [
        [0.091, 0.08],
        [0.104, 0.08]
      ])
    }
    if (hoodie || jacket) {
      sleeve(details, trim, [
        [cuff - 0.037, 0.05],
        [cuff - 0.03, 0.052],
        [cuff - 0.001, 0.047],
        [cuff + 0.006, 0.043]
      ])
      if (jacket) {
        sleeve(details, c, [
          [0.069, 0.079],
          [0.096, 0.079]
        ])
        sleeve(details, c, [
          [0.108, 0.078],
          [0.12, 0.077]
        ])
        sleeve(details, pearl, [
          [cuff - 0.023, 0.052],
          [cuff - 0.014, 0.052]
        ])
      }
    } else {
      const detail = (lo: number, hi: number, size: number, color: Color) =>
        sleeve(details, color, [
          [lo, size - 0.003],
          [lo + 0.004, size],
          [hi - 0.004, size],
          [hi, size - 0.003]
        ])
      if (flight) {
        detail(0.051, 0.144, 0.081, shade)
        detail(0.067, 0.085, 0.083, edge)
        detail(0.093, 0.105, 0.083, pearl)
      }
      detail(cuff - 0.114, cuff, 0.067, dark)
      detail(cuff - 0.106, cuff - 0.09, 0.069, edge)
      detail(cuff - 0.026, cuff - 0.011, 0.069, edge)
    }
  }
}
