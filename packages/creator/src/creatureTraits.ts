import { Color, CatmullRomCurve3, Vector3 } from 'three'
import { Fabric, blend, type Binding, type Profile, type Point } from './tailor'
import type { Recipe } from './types'

type Joints = Record<string, number>

// Model the membrane as a closed, cambered skin. Both its spars and the
// scalloped web sample identical skin weights as the elbow and wrist flex.
export function dragonWings(m: Fabric, ids: Joints, r: Recipe) {
  const hide = new Color(r.skin),
    ink = hide.clone().lerp(new Color(r.hairColor), 0.68)
  const coral = new Color(r.bottom),
    gold = new Color(r.accent)
  const rim = coral.clone().lerp(gold, 0.33)
  const knuckles = [
    [-1.132, 0.968, 0.969],
    [-0.863, 0.669, 1.111],
    [-0.599, 0.552, 1.191],
    [-0.349, 0.566, 1.136],
    [-0.11, 0.654, 1.029],
    [0.173, 0.825, 0.857]
  ]
  for (const side of ['Left', 'Right']) {
    const s = side === 'Left' ? 1 : -1
    const root = ids[side + 'Wing'],
      elbow = ids[side + 'WingElbow'],
      wrist = ids[side + 'WingWrist']
    const across = (z: number) => s * (0.202 - 0.19 * z + 0.091 * Math.sin((0.173 - z) * 2.64))
    const skin = blend(root, (p) => -p.z, [elbow, 0.105, 0.127], [wrist, 0.42, 0.149])
    const membrane: Profile[] = [],
      edge: Profile[] = []
    for (let i = 1; i < knuckles.length; i++) {
      const [a, base, top] = knuckles[i - 1],
        [b, end, ridge] = knuckles[i]
      for (let j = i === 1 ? 0 : 1; j <= 9; j++) {
        const t = j / 9,
          z = a + (b - a) * t
        const bend = Math.sin(t * Math.PI)
        const crest = top + (ridge - top) * t + 0.009 * bend
        const bottom = base + (end - base) * t + 0.081 * bend
        const depth = (crest - bottom) * 0.5
        membrane.push([z, 0.014, depth, bottom + depth, -across(z), coral.clone().lerp(rim, 0.77 * bend)])
        const radius = 0.008 + 0.036 * ((z + 1.132) / 1.305) ** 0.69
        edge.push([z, radius, radius * 1.05, crest, -across(z), hide])
      }
    }
    m.loft(coral, skin, membrane, { along: [0, 0, 1], front: [0, 1, 0], count: 18, power: 0.54 })
    const border: Profile[] = membrane.map(([z, , , centre, x], i) => [z, 0.015, 0.007, centre! - membrane[i][2]!, x])
    m.loft(ink, skin, border, { along: [0, 0, 1], front: [0, 1, 0], count: 10 })
    m.loft(hide, skin, edge, { along: [0, 0, 1], front: [0, 1, 0], count: 14 })
    const wristZ = -0.599
    for (let i = 1; i < knuckles.length - 1; i++) {
      const [z, end] = knuckles[i],
        ribs: Profile[] = []
      for (let j = 0; j <= 12; j++) {
        const t = j / 12
        const at = z + (wristZ - z) * t + 0.1 * Math.sin(t * Math.PI)
        const radius = 0.019 + t * 0.009
        ribs.push([end + (1.19 - end) * t, radius, radius * 1.24, at, across(at), j === 0 ? gold : ink])
      }
      m.loft(ink, skin, ribs, { count: 10 })
      m.loft(
        gold,
        skin,
        [
          [0, 0.014],
          [0.019, 0.012],
          [0.048, 0.001]
        ],
        { origin: [across(z), end + 0.01, z], along: [0, -1, -0.44], count: 10 }
      )
    }
    m.ellipsoid(hide, skin, [across(wristZ), 1.172, wristZ], [0.051, 0.05, 0.052])
    m.loft(
      gold,
      skin,
      [
        [1.174, 0.037, 0.033, wristZ, across(wristZ)],
        [1.231, 0.024, 0.024, -0.578, across(wristZ)],
        [1.275, 0.002, 0.002, -0.534, across(wristZ)]
      ],
      { count: 12 }
    )
  }
}

// Dorsal plates on the dragon continue down the mobile tail. The same
// bind functions move their bases and the underlying scales together.
export function dragonSpines(
  m: Fabric,
  skin: Binding,
  shade: Color,
  tips: Color,
  z: number,
  y: number,
  radius: number
) {
  m.loft(
    shade,
    skin,
    [
      [0, radius * 0.51, radius],
      [radius * 0.55, radius * 0.47, radius * 0.81, -radius * 0.13],
      [radius * 1.24, radius * 0.34, radius * 0.52, -radius * 0.36, 0, shade],
      [radius * 1.67, radius * 0.17, radius * 0.24, -radius * 0.67, 0, tips],
      [radius * 1.92, radius * 0.03, radius * 0.05, -radius * 0.92, 0, tips]
    ],
    { origin: [0, y, z], count: 12 }
  )
}

export function tailShape(m: Fabric, ids: Joints, r: Recipe) {
  const skin = new Color(r.skin),
    mane = new Color(r.hairColor)
  const cream = skin.clone().lerp(new Color('#fff1d6'), 0.81)
  const shadow = skin.clone().lerp(mane, 0.54)
  if (r.family === 'cat') {
    const bind = blend(ids.Tail, (p) => p.y, [ids.TailMid, 0.934, 0.077], [ids.TailTip, 1.159, 0.112])
    const curve = new CatmullRomCurve3([
      new Vector3(0, 0.76, -0.485),
      new Vector3(-0.03, 0.879, -0.707),
      new Vector3(0.043, 1.033, -0.825),
      new Vector3(0.12, 1.167, -0.845),
      new Vector3(0.103, 1.271, -0.806),
      new Vector3(0.057, 1.314, -0.741),
      new Vector3(-0.04, 1.27, -0.684)
    ])
    const n = 40,
      axis = curve.computeFrenetFrames(n, false),
      centres = curve.getSpacedPoints(n)
    const coat: Profile[] = centres.map(({ x, y, z }, index) => {
      const f = index / n
      const radius = (0.065 - 0.017 * f) * (index > 37 ? Math.sqrt(Math.max(0.0005, 1 - ((index - 37) / 3) ** 2)) : 1)
      return [y, radius, radius, z, x, index >= 34 ? cream : index % 8 <= 2 ? mane : skin]
    })
    m.loft(skin, bind, coat, {
      count: 16,
      adjust: (p, i) => {
        const { x, z } = p.sub(centres[i])
        p.copy(centres[i]).addScaledVector(axis.normals[i], x).addScaledVector(axis.binormals[i], -z)
      }
    })
    return
  }
  const stag = r.family === 'stag'
  const tail = blend(
    ids.Tail,
    (p) => -p.z,
    [ids.TailMid, stag ? 0.607 : 0.73, stag ? 0.042 : 0.115],
    [ids.TailTip, stag ? 0.692 : 0.96, stag ? 0.041 : 0.112]
  )
  let profile: Profile[]
  if (stag) {
    profile = [
      [-0.796, 0.003, 0.003, 0.921, 0, cream],
      [-0.752, 0.046, 0.064, 0.874, 0, cream],
      [-0.698, 0.072, 0.083, 0.831, 0, cream],
      [-0.647, 0.081, 0.091, 0.79, 0, cream],
      [-0.574, 0.069, 0.074, 0.776, 0, skin],
      [-0.51, 0.052, 0.062, 0.77, 0, skin]
    ]
  } else if (r.family === 'dragon') {
    profile = [
      [-1.254, 0.003, 0.004, 0.457],
      [-1.143, 0.027, 0.026, 0.452],
      [-1.027, 0.04, 0.049, 0.469],
      [-0.912, 0.071, 0.076, 0.5],
      [-0.784, 0.097, 0.107, 0.569],
      [-0.676, 0.118, 0.126, 0.651],
      [-0.574, 0.134, 0.134, 0.727],
      [-0.46, 0.131, 0.129, 0.763]
    ]
    for (const [z, y, radius] of [
      [-0.575, 0.827, 0.061],
      [-0.718, 0.698, 0.052],
      [-0.848, 0.603, 0.044],
      [-0.962, 0.518, 0.038],
      [-1.076, 0.476, 0.031]
    ]) {
      dragonSpines(m, tail, mane, cream, z, y, radius)
    }
    m.loft(
      new Color(r.accent),
      ids.TailTip,
      [
        [-1.342, 0.002, 0.002, 0.496],
        [-1.24, 0.029, 0.071, 0.451],
        [-1.174, 0.035, 0.104, 0.45],
        [-1.165, 0.027, 0.075, 0.45],
        [-1.116, 0.011, 0.026, 0.46]
      ],
      { along: [0, 0, 1], front: [0, 1, 0], count: 14 }
    )
  } else {
    profile = [
      [-1.237, 0.005, 0.005, 0.859, 0, cream],
      [-1.19, 0.048, 0.063, 0.755, 0, cream],
      [-1.118, 0.093, 0.121, 0.682, 0, cream],
      [-1.04, 0.121, 0.156, 0.638, 0, cream],
      [-1.021, 0.124, 0.159, 0.636, 0, mane],
      [-0.94, 0.135, 0.172, 0.613, 0, mane],
      [-0.806, 0.128, 0.158, 0.62],
      [-0.706, 0.105, 0.131, 0.682],
      [-0.592, 0.082, 0.084, 0.772],
      [-0.46, 0.073, 0.072, 0.788]
    ]
  }
  m.loft(r.family === 'dragon' ? skin : shadow, tail, profile, { along: [0, 0, 1], front: [0, 1, 0], count: 24 })
}

export function clovenHoof(body: Fabric, binding: Binding, x: number, z: number, dark: Color) {
  const rim = dark.clone().lerp(new Color('#fff2da'), 0.29)
  for (const sign of [-1, 1]) {
    const origin: Point = [x, 0, z + 0.042]
    body.loft(
      dark,
      binding,
      [
        [0, 0.033, 0.089, 0, sign * 0.0375],
        [0.013, 0.034, 0.089, 0, sign * 0.038],
        [0.044, 0.031, 0.081, -0.007, sign * 0.033],
        [0.077, 0.028, 0.063, -0.025, sign * 0.025, rim],
        [0.088, 0.022, 0.045, -0.035, sign * 0.023, dark],
        [0.104, 0.021, 0.039, -0.037, sign * 0.021, dark]
      ],
      { origin, count: 18, power: 0.71 }
    )
  }
}
