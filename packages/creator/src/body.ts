import { Color, MathUtils, Scene, SkinnedMesh, Vector3 } from 'three'
import { bodyRig, type Rig, type Side } from './bodyRig'
import { blend, Fabric, type Point, type Profile } from './tailor'
import { garments } from './garments'
import type { Recipe } from './types'

const slate = new Color('#262636')
const sole = new Color('#f9efda')
const gold = new Color('#efb74c')

function hands(skin: Fabric, trim: Fabric, rig: Rig, side: Side, r: Recipe) {
  const { sign, forearm, hand, digits } = side
  const w = rig.wristX
  const tint = new Color(r.skin),
    metal = r.family === 'robot'
  const bind = blend(forearm, (p) => Math.abs(p.x), [hand, w, 0.032])
  const origin: Point = [sign * w, rig.shoulderY, 0]
  skin.loft(
    tint,
    bind,
    [
      [-0.061, 0.039, 0.038],
      [-0.038, 0.036, 0.034],
      [-0.014, 0.031, 0.034],
      [0, 0.029, 0.034],
      [0.036, 0.029, 0.049, 0.005],
      [0.064, 0.026, 0.05, 0.001],
      [0.083, 0.022, 0.047],
      [0.094, 0.017, 0.04, 0.003],
      [0.099, 0.008, 0.023, 0.006]
    ],
    { origin, along: [sign, 0, 0], count: 16 }
  )
  if (metal) {
    trim.loft(
      slate,
      bind,
      [
        [-0.018, 0.036, 0.037],
        [-0.004, 0.037, 0.038],
        [0.003, 0.034, 0.035]
      ],
      { origin, along: [sign, 0, 0], count: 16 }
    )
    trim.ellipsoid(new Color(r.accent), hand, [(w + 0.055) * sign, rig.shoulderY + 0.024, 0], [0.018, 0.006, 0.024])
  }
  digits.forEach(({ first, middle, end, base, along, length }, i) => {
    const weights = blend(
      hand,
      (p) => ((p.x - base[0]) * along[0] + (p.y - base[1]) * along[1] + (p.z - base[2]) * along[2]) / length,
      [first, 0, 0.14],
      [middle, 0.44, 0.115],
      [end, 0.74, 0.113]
    )
    const radius = [0.0157, 0.0114, 0.0115, 0.0109, 0.01][i]
    const rows: Profile[] = [
      [-0.17, 1.04],
      [0, 1.04],
      [0.15, 1.01],
      [0.34, 0.96],
      [0.44, 1],
      [0.54, 0.93],
      [0.66, 0.87],
      [0.74, 0.9],
      [0.83, 0.86],
      [0.92, 0.79],
      [0.98, 0.58],
      [1, 0.23]
    ]
    skin.loft(
      tint,
      weights,
      rows.map(([t, radiusScale]) => {
        const thickness = radius * radiusScale
        const seam = metal && (t === 0.44 || t === 0.74)
        return [t * length, thickness, thickness, 0, 0, seam ? slate : tint]
      }),
      { origin: base, along, count: 10 }
    )
    if (!metal && i > 0) {
      const nail: Point = [
        base[0] + along[0] * length * 0.87,
        base[1] + along[1] * length * 0.87 + radius * 0.78,
        base[2] + along[2] * length * 0.87
      ]
      skin.ellipsoid(tint.clone().lerp(sole, 0.17), end, nail, [0.008, 0.0016, 0.0056], 8)
    }
  })
}

function trousers(pants: Fabric, trim: Fabric, rig: Rig, r: Recipe) {
  const { wide: w, thick: d, hipX, hips } = rig
  const c = new Color(r.bottom),
    shade = c.clone().multiplyScalar(0.63)
  const cargo = r.outfit === 'flight',
    tunic = r.outfit === 'tunic'
  for (const { sign, thigh, shin, foot } of rig.sides) {
    const x = sign * hipX
    const bind = blend(foot, (p) => p.y, [shin, 0.112, 0.045], [thigh, 0.467, 0.069], [hips, 0.835, 0.072])
    const rows: Profile[] = [
      [0.124, 0.05, 0.051, -0.016],
      [0.155, 0.055, 0.053, -0.016],
      [0.181, 0.055, 0.054, -0.016],
      [0.195, 0.063, 0.058, -0.015],
      [0.216, 0.064, 0.06, -0.012],
      [0.266, 0.067, 0.066, -0.01],
      [0.325, 0.073, 0.074, -0.007],
      [0.381, 0.07, 0.071, 0.002],
      [0.413, 0.067, 0.069, 0.008],
      [0.443, 0.068, 0.072, 0.011],
      [0.467, 0.072, 0.076, 0.012],
      [0.502, 0.073, 0.077, 0.01],
      [0.554, 0.078, 0.081, 0.008],
      [0.619, 0.084, 0.088, 0.005],
      [0.699, 0.088, 0.095, 0],
      [0.72, 0.09, 0.098, 0],
      [0.734, 0.09, 0.103, 0],
      [0.755, 0.09, 0.107, 0],
      [0.79, 0.09, 0.114, 0],
      [0.82, 0.088, 0.118, 0],
      [0.866, 0.076, 0.108, 0],
      [0.897, 0.068, 0.096, 0]
    ]
    const origin: Point = [x, 0, 0]
    // Each tube widens into one half of the waistband. At the inner
    // seam both legs meet on the sagittal plane and share pelvis weights.
    const weight: typeof bind = (p) => {
      if (p.y <= 0.674) return bind(p)
      const amount = MathUtils.smoothstep(p.y, 0.674, 0.73)
      const join = amount * (1 - MathUtils.smoothstep(Math.abs(p.x), 0.003, 0.115 * w))
      return [thigh, hips, Math.max(join, MathUtils.smoothstep(p.y, 0.782, 0.891))]
    }
    pants.loft(
      c,
      weight,
      rows.map(([y, a, b, z]) => [y, a * w, b! * d, z]),
      {
        origin,
        count: 20,
        adjust(p, row) {
          if (p.y <= 0.675) return
          const [, radius, depth, z] = rows[row]
          const t = MathUtils.smoothstep(p.y, 0.675, 0.757)
          const lateral = ((p.x - x) * sign) / (radius * w)
          const angle = Math.acos(MathUtils.clamp(-lateral, -1, 1))
          const arc = Math.max(0, angle - Math.PI / 10) / 1.8
          const slope = Math.sin(arc)
          p.x = MathUtils.lerp(p.x, (hipX + radius * w) * sign * slope, t)
          const offset = Math.abs(p.z - z!) < 1e-7 ? 0 : Math.sign(p.z - z!) * depth! * d * Math.cos(arc)
          p.z = MathUtils.lerp(p.z, z! + offset, t)
        }
      }
    )
    if (!tunic) {
      trim.loft(
        shade,
        bind,
        [
          [0.139, 0.058 * w, 0.055 * d, -0.016],
          [0.148, 0.061 * w, 0.058 * d, -0.016],
          [0.18, 0.062 * w, 0.058 * d, -0.016],
          [0.189, 0.059 * w, 0.055 * d, -0.016]
        ],
        { origin, count: 16 }
      )
    }
    if (cargo) {
      // Independent kneepads and a flat thigh pocket behind its flap.
      trim.loft(
        shade,
        bind,
        [
          [0.397, 0.031 * w, 0.023, 0.066 * d],
          [0.413, 0.051 * w, 0.026, 0.067 * d],
          [0.444, 0.061 * w, 0.031, 0.068 * d],
          [0.492, 0.059 * w, 0.029, 0.071 * d],
          [0.518, 0.047 * w, 0.024, 0.072 * d],
          [0.532, 0.029 * w, 0.018, 0.068 * d]
        ],
        { origin, power: 0.6, count: 16 }
      )
      const pos: Point = [x * 1.82, 0, 0.005]
      trim.loft(
        shade,
        thigh,
        [
          [0.586, 0.018 * w, 0.046],
          [0.602, 0.034 * w, 0.063],
          [0.691, 0.038 * w, 0.069],
          [0.708, 0.028 * w, 0.058]
        ],
        { origin: pos, power: 0.58, count: 16 }
      )
      trim.loft(
        c,
        thigh,
        [
          [0.665, 0.039 * w, 0.071],
          [0.706, 0.042 * w, 0.073],
          [0.716, 0.035 * w, 0.068]
        ],
        { origin: pos, power: 0.48, count: 16 }
      )
      trim.pipe(new Color(r.accent), thigh, [x * 1.92, 0.664, 0.078], [x * 1.92, 0.697, 0.078], 0.008, 0.004, 0.62)
    }
  }
}

function boots(shoes: Fabric, rig: Rig, side: Side, r: Recipe) {
  const { sign, foot, toe, shin } = side
  const c = new Color(r.shoes),
    a = new Color(r.accent),
    shade = c.clone().multiplyScalar(0.51)
  const tall = r.outfit === 'tunic' || r.outfit === 'flight'
  const origin: Point = [sign * rig.hipX, 0, 0]
  // Let narrow avatars keep broad shoes while keeping their soles apart.
  const width = Math.min(1.18, (rig.wide + 1) / 2, rig.hipX / 0.082)
  const bind = blend(foot, (p) => p.z, [toe, 0.113, 0.05])
  const upper = blend(foot, (p) => p.y, [shin, 0.116, 0.042])
  const sections = (rows: Profile[]): Profile[] =>
    rows.map(([at, rx, rz, z, x, tint]) => [at, rx * width, rz, z, x, tint])
  shoes.loft(
    tall ? slate : sole,
    bind,
    sections([
      [0, 0.069, 0.127, 0.054],
      [0.004, 0.076, 0.136, 0.054],
      [0.012, 0.079, 0.14, 0.054],
      [0.035, 0.079, 0.14, 0.054],
      [0.043, 0.077, 0.137, 0.054],
      [0.045, 0.074, 0.133, 0.054]
    ]),
    { origin, count: 24, power: 0.69 }
  )
  shoes.loft(
    c,
    bind,
    sections([
      [0.041, 0.075, 0.135, 0.054],
      [0.052, 0.075, 0.135, 0.054],
      [0.076, 0.072, 0.127, 0.049],
      [0.092, 0.069, 0.108, 0.032],
      [0.117, 0.066, 0.084, 0.01],
      [0.128, 0.059, 0.067, -0.004],
      [0.14, 0.052, 0.056, -0.01]
    ]),
    { origin, count: 24, power: 0.68 }
  )
  const front = (x: number, y: number, z: number): Point => [origin[0] + x * width, y, z]
  if (tall) {
    shoes.loft(
      c,
      upper,
      sections([
        [0.089, 0.066, 0.079, 0.003],
        [0.124, 0.068, 0.072, -0.009],
        [0.166, 0.069, 0.069, -0.012],
        [0.228, 0.074, 0.075, -0.014],
        [0.26, 0.078, 0.08, -0.01],
        [0.277, 0.075, 0.077, -0.01]
      ]),
      { origin, count: 20 }
    )
    shoes.loft(
      shade,
      upper,
      sections([
        [0.224, 0.077, 0.078, -0.014],
        [0.232, 0.08, 0.082, -0.014],
        [0.272, 0.082, 0.083, -0.01],
        [0.28, 0.079, 0.081, -0.01]
      ]),
      { origin, count: 20 }
    )
    shoes.loft(
      r.outfit === 'tunic' ? gold : a,
      upper,
      sections([
        [0.244, 0.082, 0.084, -0.013],
        [0.258, 0.083, 0.085, -0.012]
      ]),
      { origin, count: 20 }
    )
    shoes.pipe(shade, bind, front(-0.046, 0.095, 0.117), front(0.046, 0.095, 0.117), 0.012, 0.013, 0.65)
  } else {
    shoes.loft(
      shade,
      upper,
      sections([
        [0.111, 0.066, 0.074, 0.001],
        [0.123, 0.068, 0.072, -0.003],
        [0.154, 0.065, 0.067, -0.014],
        [0.16, 0.061, 0.065, -0.013]
      ]),
      { origin, count: 16 }
    )
    // Contrast heel tab, lace bars and a coloured side slash.
    shoes.pipe(a, upper, front(0, 0.113, -0.075), front(0, 0.17, -0.075), 0.012, 0.005, 0.52)
    for (let i = 0; i < 3; i++) {
      const y = 0.091 + i * 0.013,
        z = 0.152 - i * 0.031
      shoes.pipe(c.r > 0.6 && c.g > 0.6 ? shade : sole, bind, front(-0.038, y, z), front(0.038, y, z), 0.0048, 0.006)
    }
    for (const s of [-1, 1]) {
      shoes.pipe(a, foot, front(0.073 * s, 0.056, 0.064), front(0.064 * s, 0.113, 0.006), 0.012, 0.009, 0.54)
    }
  }
}

function anatomy(body: Fabric, rig: Rig, r: Recipe) {
  const c = new Color(r.skin),
    machine = r.family === 'robot'
  const neck = blend(rig.thorax, (p) => p.y, [rig.neck, 1.31, 0.025], [rig.head, 1.44, 0.048])
  const width = rig.thick * 0.064
  body.loft(machine ? slate : c, neck, [
    [1.266, width * 1.24],
    [1.32, width],
    [1.39, width],
    [1.442, width * 1.2],
    [1.5, width * 1.3]
  ])
  if (machine)
    body.loft(c, neck, [
      [1.378, width + 0.004],
      [1.392, width + 0.004]
    ])
  if (r.family === 'fox') {
    // A swept brush tail lying behind the hip and clear of the legs.
    const cream = sole.clone().lerp(c, 0.08)
    body.loft(
      c,
      rig.hips,
      [
        [0, 0.036],
        [0.047, 0.053, 0.052, 0.014],
        [0.102, 0.077, 0.074, 0.025],
        [0.154, 0.081, 0.084, 0.037],
        [0.219, 0.078, 0.074, 0.045],
        [0.248, 0.073, 0.067, 0.055],
        [0.257, 0.071, 0.065, 0.06, 0, cream],
        [0.292, 0.058, 0.049, 0.072, 0, cream],
        [0.332, 0.032, 0.026, 0.096, 0, cream],
        [0.372, 0.004, 0.004, 0.12, 0, cream]
      ],
      { origin: [0, 0.813, -0.078], along: [0.55, -0.08, -1], front: [0, 1, 0], count: 20 }
    )
  } else if (r.family === 'bear' || r.family === 'rabbit') {
    const size = r.family === 'bear' ? 0.061 : 0.085
    body.ellipsoid(c, rig.hips, [0, 0.79, -0.134], [size, size, size], 20)
  }
}

export function buildBody(scene: Scene, recipe: Recipe) {
  const rig = bodyRig(scene, recipe)
  const body = new Fabric(),
    top = new Fabric(),
    bottom = new Fabric(),
    shoes = new Fabric(),
    details = new Fabric()
  anatomy(body, rig, recipe)
  garments(top, details, rig, recipe)
  trousers(bottom, details, rig, recipe)
  for (const side of rig.sides) {
    hands(body, details, rig, side, recipe)
    boots(shoes, rig, side, recipe)
  }
  body.stitch(scene, rig.skeleton, 'Body', 0.62, recipe.family === 'robot' ? 0.35 : 0)
  top.stitch(scene, rig.skeleton, 'Top')
  bottom.stitch(scene, rig.skeleton, 'Bottom')
  shoes.stitch(scene, rig.skeleton, 'Footwear', 0.58)
  details.stitch(scene, rig.skeleton, 'Details', 0.68)
  // Adjust the bind surface and joint origins together. Keep hand length
  // and foot width independent of the torso, including at the slider limits.
  const shoulder = (recipe.shoulders ?? 0) * 0.00032 * rig.wide
  const hip = (recipe.hips ?? 0) * 0.00019 * rig.wide
  if (shoulder || hip) {
    for (const node of scene.children) {
      if (!(node instanceof SkinnedMesh)) continue
      const positions = node.geometry.attributes.position
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i),
          y = positions.getY(i)
        const torso = MathUtils.smoothstep(y, 0.89, 1.24)
        const thigh =
          hip * MathUtils.smoothstep(Math.abs(x), 0, rig.hipX) * (1 + 0.52 * MathUtils.smoothstep(y, 0.55, 0.81))
        const shoulderLine = shoulder * MathUtils.smoothstep(Math.abs(x), 0.03, rig.shoulderX)
        positions.setX(i, x + Math.sign(x) * MathUtils.lerp(thigh, shoulderLine, torso))
      }
      node.geometry.computeVertexNormals()
    }
    for (const { sign, arm, thigh } of rig.sides) {
      for (const [index, dx] of [
        [arm, shoulder],
        [thigh, hip * 1.52]
      ]) {
        const joint = rig.skeleton.bones[index]
        const pt = joint.getWorldPosition(new Vector3())
        pt.x += sign * dx
        joint.position.copy(joint.parent!.worldToLocal(pt))
      }
      const lower = rig.skeleton.bones[thigh].children[0]
      const knee = lower.getWorldPosition(new Vector3())
      knee.x -= sign * hip * 0.52
      lower.position.copy(lower.parent!.worldToLocal(knee))
    }
    scene.updateMatrixWorld(true)
    rig.skeleton.calculateInverses()
  }
  return rig.skeleton
}
