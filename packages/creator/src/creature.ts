import { Bone, Color, Group, Skeleton, type Scene } from 'three'
import { Fabric, blend, type Point, type Profile } from './tailor'
import { coat } from './creatureCoat'
import { creatureHead } from './creatureHead'
import { hasWings, type Recipe } from './types'
import { clovenHoof, dragonWings, dragonSpines, tailShape } from './creatureTraits'
import { legs } from './creatureMotion'
export { poseCreature, creatureClips } from './creatureMotion'

function rig(scene: Scene, width: number, size: number, r: Recipe) {
  const armature = new Group()
  armature.name = 'Armature'
  scene.add(armature)
  const bones: Bone[] = []
  const ids: Record<string, number> = {}
  function add(name: string, parent: string, x: number, y: number, z: number) {
    const bone = new Bone()
    bone.name = name
    bone.position.set(x, y, z)
    const base = bones[ids[parent]] ?? armature
    base.attach(bone)
    ids[name] = bones.push(bone) - 1
  }
  add('Hips', '', 0, 0.72, -0.32)
  add('Spine', 'Hips', 0, 0.74, -0.07)
  add('Chest', 'Spine', 0, 0.77, 0.27)
  add('Neck', 'Chest', 0, 0.85, 0.34)
  add('Head', 'Neck', 0, 1.1, 0.56)
  add('Jaw', 'Head', 0, 1, 0.67)
  add('Tail', 'Hips', 0, 0.78, -0.47)
  if (r.family === 'cat') {
    add('TailMid', 'Tail', -0.012, 0.934, -0.758)
    add('TailTip', 'TailMid', 0.126, 1.159, -0.826)
  } else if (r.family === 'stag') {
    add('TailMid', 'Tail', 0, 0.79, -0.607)
    add('TailTip', 'TailMid', 0, 0.831, -0.692)
  } else {
    add('TailMid', 'Tail', 0, 0.67, -0.73)
    add('TailTip', 'TailMid', 0, r.family === 'dragon' ? 0.49 : 0.62, -0.96)
  }
  for (const side of ['Left', 'Right']) {
    const s = side === 'Left' ? 1 : -1
    add(side + 'Eye', 'Head', s * 0.112 * size, 1.1 + 0.022 * size, 0.56 + 0.236 * size)
    add(side + 'Ear', 'Head', s * 0.165 * size, 1.1 + 0.17 * size, 0.53)
    for (const { kind, root, knee, ankle } of legs) {
      const limb = side + kind,
        x = s * width
      add(limb + 'Upper', kind === 'Front' ? 'Chest' : 'Hips', x, root[0], root[1])
      add(limb + 'Lower', limb + 'Upper', x, knee[0], knee[1])
      add(limb + 'Paw', limb + 'Lower', x, ankle[0], ankle[1])
      add(limb + 'Toes', limb + 'Paw', x, 0.055, ankle[1] + 0.082)
    }
    if (hasWings(r.family)) {
      add(side + 'Wing', 'Chest', s * 0.15, 0.86, 0.18)
      add(side + 'WingElbow', side + 'Wing', s * 0.3, 1.005, -0.105)
      add(side + 'WingWrist', side + 'WingElbow', s * 0.37, 0.994, -0.42)
    }
  }
  scene.updateMatrixWorld(true)
  return { ids, skeleton: new Skeleton(bones) }
}

function wings(m: Fabric, ids: Record<string, number>, r: Recipe) {
  const blue = new Color(r.bottom),
    teal = new Color(r.top),
    gold = new Color(r.accent)
  const light = new Color(r.skin).lerp(new Color('#fff6d8'), 0.54)
  const ink = blue.clone().lerp(new Color('#191b37'), 0.42)
  for (const side of ['Left', 'Right']) {
    const s = side === 'Left' ? 1 : -1
    const root = ids[side + 'Wing'],
      elbow = ids[side + 'WingElbow'],
      wrist = ids[side + 'WingWrist']
    const skin = blend(root, (p) => -p.z, [elbow, 0.105, 0.108], [wrist, 0.42, 0.122])
    // Cambered leading edge. The long primaries radiate from the wrist.
    m.loft(
      teal,
      skin,
      [
        [-0.64, 0.012, 0.015, 0.94, -s * 0.364],
        [-0.45, 0.052, 0.092, 0.963, -s * 0.355],
        [-0.21, 0.081, 0.121, 0.936, -s * 0.323],
        [0, 0.099, 0.15, 0.91, -s * 0.26],
        [0.143, 0.089, 0.117, 0.854, -s * 0.183],
        [0.222, 0.038, 0.04, 0.827, -s * 0.14]
      ],
      { along: [0, 0, 1], front: [0, 1, 0] }
    )
    for (let layer = 0; layer < 3; layer++) {
      const count = [11, 10, 8][layer]
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1)
        const z0 = -0.452 + 0.56 * t + 0.04 * layer
        const y0 = 1.04 - 0.12 * t + 0.002 * layer
        const x0 = (0.371 - 0.1 * t + 0.044 * layer) * s
        const len = (0.66 - 0.28 * t) * (1 - 0.285 * layer)
        const dy = (-0.25 - 0.5 * t + 0.025 * layer) * len
        const dx = (0.035 + 0.12 * t) * s * len
        const shade = [blue, teal, light][layer].clone().lerp(layer === 0 ? ink : blue, 0.28 * t)
        const band = layer === 0 ? teal : layer === 1 ? gold : light
        const radius = (0.056 + 0.021 * t) * (1 - 0.11 * layer)
        const profile: Profile[] = []
        for (const f of [0, 0.18, 0.47, 0.68, 0.72, 0.81, 0.847, 0.93, 0.989, 1]) {
          const w = radius * (0.03 + Math.sin(Math.PI * f) ** 0.55)
          const dye = f >= 0.81 ? shade.clone().lerp(ink, 0.18) : f >= 0.72 ? band : shade
          profile.push([len * f, w * 0.43, w, Math.sin(f * Math.PI) * 0.018, 0, dye])
        }
        m.loft(shade, skin, profile, {
          origin: [x0, y0, z0],
          along: [dx, dy, -len],
          front: [0, 1, 0],
          count: 10
        })
      }
    }
  }
}

export function buildCreature(scene: Scene, r: Recipe) {
  const griffin = r.family === 'griffin',
    dragon = r.family === 'dragon',
    cat = r.family === 'cat',
    stag = r.family === 'stag'
  const build = 1 + r.build * 0.0016,
    width = 0.154 * build,
    size = 1 + r.headSize * 0.0014
  const { ids, skeleton } = rig(scene, width, size, r)
  const body = new Fabric(),
    collar = new Fabric(),
    plumage = new Fabric()
  const skin = new Color(r.skin),
    mane = new Color(r.hairColor),
    cream = skin.clone().lerp(new Color('#fff1d6'), 0.81)
  const sock = new Color(r.shoes),
    gold = new Color(r.accent),
    fabric = new Color(r.top)
  const shadow = skin.clone().lerp(mane, 0.54)
  const core = blend(ids.Hips, (p) => p.z, [ids.Spine, -0.14, 0.15], [ids.Chest, 0.16, 0.139])
  const torso = coat(r, false, [
    [-0.597, 0.027, 0.04, 0.723],
    [-0.572, 0.109, 0.123, 0.718],
    [-0.538, 0.154, 0.161, 0.714],
    [-0.441, 0.204, 0.201, 0.73],
    [-0.322, 0.214, 0.227, 0.717],
    [-0.21, 0.192, 0.207, 0.721],
    [-0.108, 0.181, 0.196, 0.721],
    [0.022, 0.197, 0.232, 0.7],
    [0.159, 0.215, 0.272, 0.681],
    [0.282, 0.238, 0.276, 0.696],
    [0.398, 0.224, 0.25, 0.716],
    [0.488, 0.16, 0.174, 0.728],
    [0.54, 0.051, 0.08, 0.76]
  ])
  body.loft(skin, core, torso.rows, {
    along: [0, 0, 1],
    front: [0, 1, 0],
    count: torso.count,
    adjust: (p) => {
      p.x *= build * (stag ? 0.9 : cat ? 1.075 : 1)
      if (stag) p.y = 0.74 + (p.y - 0.74) * 0.84
      if (cat) p.y = 0.73 + (p.y - 0.73) * 1.09
    }
  })
  if (dragon) {
    const tips = gold.clone().lerp(mane, 0.24)
    for (const [z, base, w] of [
      [-0.447, 0.908, 0.065],
      [-0.303, 0.922, 0.071],
      [-0.159, 0.89, 0.075],
      [-0.013, 0.9, 0.081],
      [0.145, 0.932, 0.087],
      [0.294, 0.927, 0.077]
    ]) {
      dragonSpines(body, core, mane, tips, z, base, w)
    }
  }
  const neck = blend(ids.Chest, (p) => p.y, [ids.Neck, 0.84, 0.105], [ids.Head, 1.027, 0.075])
  body.loft(skin, neck, [
    [0.58, 0.131, 0.121, 0.35],
    [0.76, 0.218, 0.226, 0.31],
    [0.87, 0.213, 0.24, 0.341],
    [0.954, 0.207, 0.197, 0.414],
    [1.039, 0.188, 0.194, 0.496],
    [1.16, 0.136, 0.105, 0.545]
  ])
  if (dragon || stag || cat) {
    const chest = dragon ? gold.clone().lerp(cream, 0.29) : cream
    body.loft(
      chest,
      neck,
      [
        [0.5, 0.049, 0.018, 0.433],
        [0.58, 0.113, 0.043, 0.463],
        [0.714, 0.179, 0.071, 0.487],
        [0.839, 0.181, 0.074, 0.518],
        [0.911, 0.162, 0.069, 0.538],
        [0.963, 0.106, 0.093, 0.524]
      ],
      { count: 22 }
    )
    if (dragon) {
      for (let i = 0; i < 3; i++) {
        const level = 0.522 + i * 0.062
        body.ellipsoid(gold, neck, [0, level, 0.47 + i * 0.032], [0.108 + 0.028 * i, 0.046, 0.039])
      }
    }
  } else
    for (let i = -3; i <= 3; i++) {
      const f = i / 3,
        x = f * 0.175
      body.loft(
        cream,
        neck,
        [
          [0.479 + 0.14 * Math.abs(f), 0.003],
          [0.571 + 0.105 * Math.abs(f), 0.044],
          [0.735, 0.076],
          [0.85, 0.069],
          [0.941, 0.025]
        ],
        {
          origin: [x, 0, 0.495 - 0.083 * f * f],
          count: 12,
          adjust: (p) => {
            p.z += 0.146 * (p.y - 0.7)
            p.x += f * 0.072 * (0.8 - p.y)
          }
        }
      )
    }
  for (const side of ['Left', 'Right']) {
    const sign = side === 'Left' ? 1 : -1
    const x = sign * width
    for (const { kind, knee, ankle } of legs) {
      const front = kind === 'Front',
        limb = side + kind
      const upper = ids[limb + 'Upper'],
        lower = ids[limb + 'Lower'],
        paw = ids[limb + 'Paw'],
        toes = ids[limb + 'Toes']
      const limbBind = blend(
        paw,
        (p) => p.y,
        [lower, ankle[0], 0.058],
        [upper, knee[0], 0.079],
        [front ? ids.Chest : ids.Hips, 0.754, 0.087]
      )
      const outline: Profile[] = [
        [0.051, 0.063, 0.067, ankle[1] + 0.02, 0, sock],
        [0.091, 0.073, 0.075, ankle[1], 0, sock],
        [0.145, 0.061, 0.061, ankle[1], 0, sock],
        [0.202, 0.055, 0.056, ankle[1] + (knee[1] - ankle[1]) * 0.16, 0, sock],
        [0.216, 0.056, 0.056, ankle[1] + (knee[1] - ankle[1]) * 0.23, 0, skin],
        [0.314, 0.067, 0.077, ankle[1] + (knee[1] - ankle[1]) * 0.57],
        [0.414, 0.081, 0.099, knee[1]],
        [0.467, 0.085, 0.12, knee[1]],
        [0.564, front ? 0.097 : 0.118, front ? 0.13 : 0.156, front ? 0.281 : -0.232],
        [0.686, front ? 0.111 : 0.136, front ? 0.157 : 0.173, front ? 0.318 : -0.326],
        [0.762, front ? 0.107 : 0.124, 0.15, front ? 0.31 : -0.351],
        [0.829, 0.077, 0.103, front ? 0.292 : -0.358],
        [0.872, 0.022, 0.033, front ? 0.282 : -0.351]
      ]
      if (cat || stag || dragon) {
        for (const row of outline) {
          const factor = stag ? (row[0] < 0.564 ? 0.67 : 0.9) : cat ? 1.09 : 1.04
          row[1] *= factor
          if (row[2] !== undefined) row[2] *= factor
          if (stag && row[0] > 0.093 && row[0] < 0.218) row[5] = mane
        }
      }
      body.loft(skin, limbBind, outline, {
        origin: [x, 0, 0],
        count: 18,
        adjust: (p) => {
          p.x = x + (p.x - x) * Math.sqrt(build)
        }
      })
      const feet = blend(paw, (p) => p.z, [toes, ankle[1] + 0.09, 0.033])
      if (stag) {
        clovenHoof(body, feet, x, ankle[1], sock)
        continue
      }
      body.loft(
        sock,
        feet,
        [
          [0.005, 0.079, 0.097, 0.035],
          [0.013, 0.088, 0.108, 0.039],
          [0.056, 0.087, 0.105, 0.039],
          [0.089, 0.077, 0.094, 0.029],
          [0.115, 0.058, 0.061, 0.006]
        ],
        { origin: [x, 0, ankle[1]], power: 0.87, count: 20 }
      )
      const pad = shadow.clone().lerp(new Color('#291f38'), 0.46)
      body.loft(
        pad,
        feet,
        [
          [0, 0.044, 0.046],
          [0.003, 0.053, 0.052],
          [0.011, 0.054, 0.053]
        ],
        { origin: [x, 0, ankle[1] + 0.014], power: 0.83, count: 12 }
      )
      for (let j = -1; j <= 1; j++) {
        const tip: Point = [x + j * 0.053, 0.044, ankle[1] + 0.119 - j * j * 0.018]
        body.ellipsoid(dragon ? skin : cream, feet, tip, [0.039, 0.04, 0.061])
        body.loft(
          pad,
          feet,
          [
            [0, 0.017, 0.032],
            [0.002, 0.02, 0.037],
            [0.014, 0.021, 0.034]
          ],
          { origin: [tip[0], 0, tip[2]], count: 12 }
        )
        if ((griffin && front) || dragon)
          collar.loft(
            gold,
            feet,
            [
              [0, 0.018],
              [0.026, 0.016],
              [0.053, 0.001]
            ],
            {
              origin: [tip[0], 0.049, tip[2] + 0.042],
              along: [0, -0.56, 1],
              front: [0, 1, 0],
              count: 10
            }
          )
      }
    }
  }
  tailShape(body, ids, r)
  const ribbon = r.outfit === 'hoodie' || r.outfit === 'tunic'
  collar.loft(
    fabric,
    neck,
    [
      [-0.062, 0.203, 0.198],
      [-0.046, 0.239, 0.241, 0, 0, gold],
      [-0.034, 0.246, 0.248, 0, 0, gold],
      [-0.026, 0.25, 0.251],
      [0.048, 0.243, 0.252],
      [0.069, 0.23, 0.236],
      [0.074, 0.196, 0.188]
    ],
    { origin: [0, 0.86, 0.372], along: [0, 1, 0.69], count: 36 }
  )
  if (ribbon) {
    collar.loft(
      fabric,
      ids.Chest,
      [
        [0.474, 0.008, 0.006, 0.605],
        [0.577, 0.12, 0.017, 0.622],
        [0.699, 0.208, 0.053, 0.563],
        [0.813, 0.21, 0.091, 0.459]
      ],
      { count: 24 }
    )
  }
  // Seat the clasp against the ruff. The shorter collars have two straps
  // and a backing pad, while the long ones finish in embroidered scarves.
  const clasp = ribbon ? 0.612 : 0.56
  collar.ellipsoid(fabric, ids.Chest, [0, 0.661, clasp - 0.024], [0.086, 0.085, 0.049])
  for (const sign of [-1, 1]) {
    const trim = r.outfit === 'flight' ? new Color(r.bottom) : gold
    if (!ribbon) {
      collar.pipe(fabric, ids.Chest, [0, 0.67, clasp - 0.009], [sign * 0.12, 0.735, 0.522], 0.033)
      collar.pipe(trim, ids.Chest, [0, 0.696, clasp], [sign * 0.098, 0.741, 0.547], 0.009)
    } else if (r.outfit === 'tunic') {
      collar.pipe(gold, ids.Chest, [0, 0.479, 0.604], [sign * 0.113, 0.579, 0.625], 0.007)
      collar.pipe(gold, ids.Chest, [sign * 0.113, 0.579, 0.625], [sign * 0.195, 0.691, 0.567], 0.007)
    }
    const upper = ids[(sign === 1 ? 'Left' : 'Right') + 'FrontUpper']
    if (r.outfit === 'flight') {
      collar.loft(
        fabric,
        upper,
        [
          [0.521, 0.101, 0.123, 0.26, 0, trim],
          [0.535, 0.106, 0.133, 0.267, 0, trim],
          [0.55, 0.108, 0.142, 0.277, 0, gold],
          [0.566, 0.11, 0.151, 0.281, 0, gold],
          [0.572, 0.114, 0.154, 0.282],
          [0.637, 0.125, 0.161, 0.303],
          [0.657, 0.123, 0.159, 0.307],
          [0.669, 0.111, 0.147, 0.314]
        ],
        { origin: [sign * width, 0, 0], count: 20 }
      )
    }
  }
  if (r.outfit === 'hoodie') {
    collar.loft(
      fabric,
      ids.Chest,
      [
        [0.786, 0.074, 0.066, 0.192],
        [0.9, 0.208, 0.14, 0.157],
        [0.99, 0.24, 0.16, 0.161],
        [1.042, 0.202, 0.118, 0.188],
        [1.059, 0.152, 0.08, 0.188]
      ],
      { count: 26 }
    )
    for (const sign of [-1, 1])
      collar.pipe(gold, ids.Chest, [sign * 0.095, 0.572, 0.63], [sign * 0.129, 0.725, 0.594], 0.009)
  }
  for (const k of [1, 0.72])
    collar.loft(
      k === 1 ? gold : new Color(r.bottom),
      ids.Chest,
      [
        [0, 0.072 * k],
        [0.02, 0.073 * k],
        [0.027, 0.061 * k]
      ],
      {
        origin: [0, 0.663, clasp + (1 - k) * 0.064],
        along: [0, 0, 1],
        front: [0, 1, 0],
        count: 8
      }
    )
  collar.loft(
    gold,
    ids.Chest,
    [
      [0, 0.035],
      [0.018, 0.002]
    ],
    {
      origin: [0, 0.663, clasp + 0.045],
      along: [0, 0, 1],
      front: [0, 1, 0],
      count: 4
    }
  )
  if (dragon) dragonWings(plumage, ids, r)
  if (griffin) wings(plumage, ids, r)
  torso.paint(body.stitch(scene, skeleton, 'Body')!)
  plumage.stitch(scene, skeleton, 'Wings')
  collar.stitch(scene, skeleton, 'Regalia', 0.48, 0.21)
  creatureHead(scene, skeleton, ids, r, size)
}
