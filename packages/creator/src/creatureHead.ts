import { coat } from './creatureCoat'
import { Color, Float32BufferAttribute, type Skeleton, type Scene } from 'three'
import type { Recipe } from './types'
import { antler, horns, leafEar, tabbyMask } from './creatureCrown'
import { Fabric, type Point, type Profile } from './tailor'

export function creatureHead(scene: Scene, skeleton: Skeleton, ids: Record<string, number>, r: Recipe, size: number) {
  const griffin = r.family === 'griffin',
    stag = r.family === 'stag',
    dragon = r.family === 'dragon',
    cat = r.family === 'cat'
  const face = new Fabric(),
    eyes = new Fabric(),
    jaw = new Fabric(),
    glasses = new Fabric(),
    brows = new Fabric()
  const skin = new Color(r.skin),
    mane = new Color(r.hairColor),
    cream = skin.clone().lerp(new Color('#fff3db'), 0.85)
  const white = new Color('#fffaf1'),
    iris = new Color(r.iris),
    ink = new Color('#251f31'),
    gold = new Color(r.accent)
  const shade = skin.clone().lerp(mane, 0.54),
    nose = griffin ? gold : ink
  const h = ids.Head,
    k = 1 + r.eyeSize * 0.0015,
    ear = 1 + r.earSize * 0.0026
  const skull = coat(r, true, [
    [-0.229, 0.067, 0.098, 0.046],
    [-0.21, 0.145, 0.163, 0.033],
    [-0.159, 0.221, 0.218, 0.023],
    [-0.091, 0.266, 0.245, 0.007],
    [0, 0.281, 0.256],
    [0.061, 0.28, 0.252],
    [0.13, 0.255, 0.234],
    [0.201, 0.201, 0.183],
    [0.241, 0.126, 0.122],
    [0.256, 0.045, 0.054]
  ])
  face.loft(skin, h, skull.rows, {
    count: skull.count,
    adjust: (p) => {
      if (cat) p.x *= 1.064
      if (stag) p.x *= 0.93
      if (dragon) p.x *= 1.015
    }
  })
  for (const side of ['Left', 'Right']) {
    const s = side === 'Left' ? 1 : -1
    const earJoint = ids[side + 'Ear']
    if (stag) {
      antler(face, h, s, mane, cream)
      leafEar(face, earJoint, s, ear, skin, cream, false)
    } else if (dragon) {
      horns(face, h, s, mane, gold, cream)
      leafEar(face, earJoint, s, ear, skin, new Color(r.bottom), true)
      for (let i = 0; i < 3; i++)
        face.ellipsoid(gold, h, [s * (0.219 - 0.024 * i), -0.061 - i * 0.022, 0.151 + 0.018 * i], [0.015, 0.013, 0.016])
    } else {
      const earProfile = (rows: number[][], inside = false): Profile[] =>
        rows.map(([y, w, d]) => {
          const z = inside ? 0.02 - (y - 0.17) * (griffin ? 1 : 0.34) : -0.044 - (y - 0.17) * (griffin ? 0.85 : 0.19)
          if (cat) return [0.151 + (y - 0.16) * ear * 0.793, w * 1.03, d, z + 0.031, s * (0.176 + 0.352 * (y - 0.17))]
          return [0.16 + (y - 0.16) * ear * (griffin ? 0.77 : 1), w, d, z, s * (0.153 + 0.401 * (y - 0.17))]
        })
      face.loft(
        shade,
        earJoint,
        earProfile([
          [0.117, 0.115, 0.08],
          [0.18, 0.124, 0.077],
          [0.27, 0.105, 0.063],
          [0.345, 0.067, 0.052],
          [0.411, 0.026, 0.028],
          [0.422, 0.004, 0.004]
        ]),
        { count: 22 }
      )
      face.loft(
        griffin ? gold : new Color('#c87377'),
        earJoint,
        earProfile(
          [
            [0.176, 0.045, 0.018],
            [0.218, 0.085, 0.022],
            [0.28, 0.066, 0.019],
            [0.341, 0.037, 0.013],
            [0.378, 0.005, 0.005]
          ],
          true
        ),
        { count: 20 }
      )
    }
    if (cat) tabbyMask(face, h, s, cream, mane, ink)
    else if (!stag && !dragon) {
      for (let i = 0; i < 3; i++) {
        face.loft(
          i === 0 ? skin : cream,
          h,
          [
            [0, 0.051, 0.044],
            [0.075, 0.087, 0.093],
            [0.146, 0.052, 0.062],
            [0.19, 0.021, 0.023],
            [0.206, 0.002, 0.002]
          ],
          {
            origin: [s * (0.158 - i * 0.017), -0.016 - i * 0.044, 0.089],
            along: [s, -0.24 - 0.23 * i, -0.48 - i * 0.12],
            count: 16
          }
        )
      }
      face.ellipsoid(cream, h, [s * 0.126, -0.083, 0.116], [0.13, 0.112, 0.119], 20)
    }
    // Paint concentric bands on a single curved cornea. Separate nested
    // spheres show through each other as the eye turns to a grazing angle.
    const pupil = ids[side + 'Eye']
    const bands: Profile[] = [
      [-0.057, 0.029, 0.035, 0, 0, ink],
      [-0.034, 0.067, 0.074, 0, 0, ink],
      [0, 0.082, 0.09, 0, 0, ink],
      [0.021, 0.081, 0.088, 0, 0, ink],
      [0.029, 0.078, 0.085, 0, 0, ink],
      [0.031, 0.076, 0.081, 0, 0, white],
      [0.046, 0.07, 0.074, 0, 0, white],
      [0.05, 0.065, 0.072, 0, 0.005 * s, white],
      [0.051, 0.063, 0.071, 0, 0.006 * s, ink],
      [0.055, 0.059, 0.067, 0, 0.007 * s, ink],
      [0.056, 0.057, 0.064, 0, 0.007 * s, iris],
      [0.062, 0.046, 0.055, 0.001, 0.009 * s, iris],
      [0.063, 0.043, 0.052, 0.002, 0.009 * s, ink],
      [0.069, 0.026, 0.032, 0.003, 0.009 * s, ink],
      [0.07, 0.004, 0.005, 0.003, 0.009 * s, ink]
    ]
    if (cat || dragon) {
      // Slit pupils taper to a point above and below the catchlight.
      const factor = cat ? 0.72 : 0.46
      bands[11][1] *= factor
      bands[12][1] *= factor
      bands[13][1] *= factor
      bands[14][1] *= factor
      if (cat) for (const index of [5, 6, 7]) bands[index][5] = iris.clone().lerp(cream, 0.55)
    }
    eyes.loft(
      ink,
      pupil,
      bands.map(([z, w, d, y, x, color]) => [z * k, w * k, d! * k, y, x, color]),
      {
        origin: [s * 0.116, 0.022, 0.209],
        along: [0, 0, 1],
        front: [0, 1, 0],
        count: 36
      }
    )
    eyes.ellipsoid(white, pupil, [s * 0.106 - 0.019 * k, 0.055, 0.209 + 0.067 * k], [0.016, 0.016, 0.007])
    eyes.ellipsoid(white, pupil, [s * 0.106 + 0.022 * k, 0.007, 0.209 + 0.068 * k], [0.006, 0.006, 0.006])
    brows.loft(
      mane.clone().lerp(ink, 0.43),
      h,
      [
        [0, 0.001],
        [0.014, 0.014],
        [0.061, 0.019],
        [0.106, 0.012],
        [0.124, 0.002]
      ],
      {
        origin: [s * 0.053, 0.106, 0.229],
        along: [s, 0.19, -0.41],
        front: [0, 1, 0],
        count: 12,
        adjust: (p) => (p.y += 0.016 * Math.sin((Math.abs(p.x) - 0.051) * 27))
      }
    )
    if (r.glasses) {
      let prev: Point = [s * 0.117, 0.022 + 0.104 * k, 0.302]
      for (let i = 1; i <= 32; i++) {
        const t = (Math.PI * i) / 16
        const next: Point = [
          s * (0.117 + 0.099 * k * Math.sin(t)),
          0.022 + 0.104 * k * Math.cos(t),
          0.302 - 0.018 * Math.sin(t)
        ]
        glasses.pipe(gold, h, prev, next, 0.008)
        prev = next
      }
      glasses.pipe(gold, h, [s * 0.212, 0.036, 0.283], [s * 0.284, 0.046, -0.076], 0.007)
    }
  }
  if (r.glasses) glasses.pipe(gold, h, [-0.039, 0.042, 0.314], [0.039, 0.042, 0.314], 0.008)
  // A separate lower lip gives the beak and muzzle an actual gap when speaking.
  if (cat) {
    jaw.ellipsoid(ink, ids.Jaw, [0, -0.125, 0.217], [0.068, 0.032, 0.064], 18)
    jaw.ellipsoid(cream, ids.Jaw, [0, -0.155, 0.211], [0.084, 0.038, 0.062], 18)
    jaw.ellipsoid(new Color('#e87e89'), ids.Jaw, [0, -0.14, 0.25], [0.033, 0.013, 0.031], 16)
  } else {
    jaw.ellipsoid(ink, ids.Jaw, [0, -0.151, 0.266], [0.114, 0.036, 0.114], 24)
    jaw.ellipsoid(griffin ? gold : cream, ids.Jaw, [0, -0.166, 0.267], [0.105, 0.044, 0.112], 24)
    jaw.ellipsoid(new Color('#e87e89'), ids.Jaw, [0, -0.142, 0.312], [0.063, 0.022, 0.068], 16)
  }
  if (dragon) {
    face.loft(
      skin,
      h,
      [
        [0.131, 0.109, 0.113, -0.042],
        [0.23, 0.123, 0.108, -0.051],
        [0.323, 0.148, 0.096, -0.062],
        [0.387, 0.147, 0.085, -0.069],
        [0.426, 0.123, 0.072, -0.082],
        [0.442, 0.067, 0.049, -0.091]
      ],
      { along: [0, 0, 1], front: [0, 1, 0], count: 32, power: 0.85 }
    )
    for (const s of [-1, 1]) {
      face.ellipsoid(shade, h, [s * 0.073, -0.032, 0.402], [0.034, 0.029, 0.034], 16)
      face.ellipsoid(ink, h, [s * 0.073, -0.021, 0.419], [0.018, 0.02, 0.021], 16)
      face.loft(
        white,
        h,
        [
          [-0.185, 0.002, 0.002, 0.333, s * 0.11],
          [-0.158, 0.013, 0.015, 0.339, s * 0.107],
          [-0.123, 0.024, 0.024, 0.347, s * 0.106]
        ],
        { count: 12 }
      )
    }
  } else if (cat) {
    face.loft(
      new Color('#ac5265'),
      h,
      [
        [-0.096, 0.004, 0.005, 0.293],
        [-0.083, 0.024, 0.014, 0.296],
        [-0.058, 0.041, 0.019, 0.294],
        [-0.046, 0.031, 0.012, 0.289],
        [-0.043, 0.014, 0.006, 0.288]
      ],
      { count: 18 }
    )
  } else if (stag) {
    face.loft(
      cream,
      h,
      [
        [-0.168, 0.092, 0.049, 0.282],
        [-0.137, 0.128, 0.11, 0.247],
        [-0.094, 0.12, 0.099, 0.246],
        [-0.043, 0.079, 0.064, 0.243],
        [0.003, 0.041, 0.044, 0.233],
        [0.026, 0.036, 0.025, 0.225],
        [0.046, 0.029, 0.009, 0.208]
      ],
      { count: 24 }
    )
    face.ellipsoid(ink, h, [0, -0.065, 0.342], [0.083, 0.046, 0.046], 22)
    face.ellipsoid(new Color('#886560'), h, [-0.018, -0.044, 0.382], [0.022, 0.008, 0.005])
  } else if (griffin) {
    face.loft(
      gold,
      h,
      [
        [0.146, 0.109, 0.106, -0.061],
        [0.225, 0.125, 0.095, -0.061],
        [0.29, 0.115, 0.087, -0.059],
        [0.35, 0.091, 0.077, -0.071],
        [0.399, 0.061, 0.054, -0.104],
        [0.429, 0.031, 0.031, -0.141],
        [0.43, 0.006, 0.008, -0.165]
      ],
      { along: [0, 0, 1], front: [0, 1, 0], count: 24 }
    )
    for (const s of [-1, 1]) face.ellipsoid(new Color('#87511e'), h, [s * 0.063, -0.012, 0.336], [0.009, 0.009, 0.015])
  } else {
    for (const s of [-1, 1]) {
      face.ellipsoid(cream, h, [s * 0.052, -0.097, 0.276], [0.099, 0.062, 0.116], 24)
      for (let i = 0; i < 3; i++)
        face.ellipsoid(
          shade,
          h,
          [s * (0.07 + 0.021 * i), -0.104 + (i === 1 ? 0.014 : 0), 0.387 - 0.01 * i],
          [0.006, 0.006, 0.008]
        )
    }
    face.loft(
      nose,
      h,
      [
        [-0.108, 0.011, 0.013, 0.37],
        [-0.087, 0.047, 0.043, 0.37],
        [-0.046, 0.075, 0.059, 0.363],
        [-0.024, 0.069, 0.056, 0.356],
        [-0.012, 0.042, 0.035, 0.35]
      ],
      { count: 24 }
    )
    face.ellipsoid(new Color('#78747f'), h, [-0.018, -0.032, 0.417], [0.021, 0.007, 0.004])
  }
  const crest = r.hair === 'none' ? 0 : r.hair === 'crest' ? 0.085 : 0.043
  if (!cat && !dragon)
    for (let i = -1; i <= 1; i++) {
      face.loft(
        i === 0 ? mane : shade,
        h,
        [
          [0, 0.045, 0.045],
          [0.071, 0.065, 0.06],
          [0.123, 0.052, 0.047],
          [0.188, 0.017, 0.015],
          [0.218, 0.002, 0.002]
        ],
        {
          origin: [i * 0.069, 0.199 - Math.abs(i) * 0.028, 0.087],
          along: [0.203 + i * 0.36, 0.41 + crest * 6, -1],
          front: [0, 1, 0],
          count: 14
        }
      )
    }

  if (dragon)
    for (let i = 0; i < 3; i++) {
      const z = 0.103 - 0.115 * i
      face.loft(
        mane,
        h,
        [
          [0.168, 0.033, 0.073, z],
          [0.238, 0.044, 0.068, z],
          [0.29, 0.031, 0.042, z - 0.04, 0, gold],
          [0.324, 0.002, 0.003, z - 0.062, 0, cream]
        ],
        { count: 14 }
      )
    }
  function finish(
    batch: Fabric,
    name: string,
    shapes: Record<string, (x: number, y: number, z: number) => Point> = {}
  ) {
    const mesh = batch.stitch(scene, skeleton, name, name === 'Eyes' ? 0.31 : 0.63)
    if (!mesh) return
    if (batch === face) skull.paint(mesh)
    const g = mesh.geometry,
      p = g.attributes.position
    if (Object.keys(shapes).length) {
      g.morphTargetsRelative = true
      g.morphAttributes.position = Object.entries(shapes).map(([key, deform]) => {
        const delta = new Float32BufferAttribute(new Float32Array(p.count * 3), 3)
        delta.name = key
        for (let i = 0; i < p.count; i++) {
          const [x, y, z] = deform(p.getX(i), p.getY(i), p.getZ(i))
          delta.setXYZ(i, x * size, y * size, z * size)
        }
        return delta
      })
      mesh.updateMorphTargets()
    }
    g.scale(size, size, size)
    g.translate(0, 1.1, 0.56)
  }
  finish(face, 'Face')
  finish(glasses, 'Eyewear')
  const zero: Point = [0, 0, 0]
  function lid(x: number, y: number, z: number): Point {
    const off = (Math.abs(x) - 0.117) / k
    // The dark outer rim forms a curved lash. Tuck the iris and catchlights
    // behind the face so a closed eye reads as a single dark line.
    const rim = z <= 0.209 + 0.0295 * k
    return [
      0,
      (0.022 - y) * (z < 0.209 + 0.025 * k ? 0.92 : 1) + 0.011 - 2.27 * off * off,
      (rim ? 0.267 : 0.205) - 1.53 * x * x - 0.49 * Math.abs(z - (0.209 + 0.018 * k)) - z
    ]
  }
  finish(eyes, 'Eyes', {
    eyeBlinkLeft: (x, y, z) => (x > 0 ? lid(x, y, z) : zero),
    eyeBlinkRight: (x, y, z) => (x < 0 ? lid(x, y, z) : zero),
    eyeWideLeft: (x, y) => (x > 0 ? [0, (y - 0.022) * 0.12, 0] : zero),
    eyeWideRight: (x, y) => (x < 0 ? [0, (y - 0.022) * 0.12, 0] : zero)
  })
  finish(brows, 'Brows', {
    browInnerUp: () => [0, 0.028, -0.012],
    browDownLeft: (x) => (x > 0 ? [0, -0.016, 0.004] : zero),
    browDownRight: (x) => (x < 0 ? [0, -0.016, 0.004] : zero)
  })
  function gape(amount: number) {
    return (_x: number, _y: number, z: number): Point => [0, -Math.max(0, z - 0.094) * amount, -0.017 * amount]
  }
  finish(jaw, 'Expression', {
    jawOpen: gape(0.33),
    mouthClose: gape(-0.046),
    mouthPucker: () => [0, 0, 0.029],
    mouthSmileLeft: (x) => [0, Math.max(x, 0) * 0.34, 0],
    mouthSmileRight: (x) => [0, Math.max(-x, 0) * 0.34, 0],
    viseme_PP: gape(-0.044),
    viseme_aa: gape(0.29),
    viseme_O: gape(0.21),
    viseme_E: gape(0.12),
    viseme_I: gape(0.09),
    viseme_U: gape(0.144)
  })
}
