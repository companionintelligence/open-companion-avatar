import {
  Bone,
  Color,
  Float32BufferAttribute,
  Matrix4,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  TorusGeometry,
  Uint16BufferAttribute,
  type Scene
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Recipe } from './types'
import { Fabric, type Point } from './tailor'
import { poseChair } from './chairPose'
export { poseChair }

// A rigid-frame active chair with independently driven push rims and front
// casters. Its frame has a separate skin so its axes never inherit hip motion.
export function addChair(scene: Scene, r: Recipe) {
  const armature = scene.getObjectByName('Armature')!
  const frame = new Bone()
  frame.name = 'ChairFrame'
  armature.add(frame)
  const bones = [frame]
  function pivot(name: string, point: Point) {
    const bone = new Bone()
    bone.name = name
    bone.position.set(...point)
    frame.add(bone)
    return bones.push(bone) - 1
  }
  const tubing = new Fabric(),
    upholstery = new Fabric(),
    hardware = new Fabric()
  const tires: TorusGeometry[] = []
  function ring(color: Color, joint: number, position: Point, radius: number, tube: number, steps = 64) {
    const g = new TorusGeometry(radius, tube, 12, steps)
    g.rotateY(Math.PI / 2).translate(...position)
    g.deleteAttribute('uv')
    const count = g.attributes.position.count
    const joints = new Uint16Array(count * 4),
      weights = new Float32Array(count * 4),
      tints = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      joints[i * 4] = joint
      weights[i * 4] = 1
      color.toArray(tints, 3 * i)
    }
    g.setAttribute('skinIndex', new Uint16BufferAttribute(joints, 4))
    g.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
    g.setAttribute('color', new Float32BufferAttribute(tints, 3))
    tires.push(g)
  }
  const width = 0.218 + 0.00043 * r.build + 0.00015 * (r.hips ?? 0)
  const ink = new Color('#1a2031'),
    rubber = new Color('#252938'),
    silver = new Color('#becddd')
  const color = new Color(r.accent),
    fabric = new Color(r.top).lerp(ink, 0.54)
  const relief = fabric.clone().lerp(silver, 0.25)
  // Seat with a rolled front edge. The contoured back leans out at the top.
  upholstery.loft(
    ink,
    0,
    [
      [0.391, width - 0.03, 0.189],
      [0.398, width, 0.207],
      [0.407, width, 0.215],
      [0.414, width, 0.215, 0, 0, color],
      [0.422, width, 0.215],
      [0.449, width - 0.002, 0.211],
      [0.463, width - 0.014, 0.199],
      [0.467, width - 0.024, 0.185]
    ],
    { origin: [0, 0, -0.045], power: 0.226, count: 32 }
  )
  upholstery.loft(
    fabric,
    0,
    [
      [0.408, width - 0.028, 0.021, -0.265],
      [0.478, width - 0.009, 0.034, -0.269],
      [0.732, width - 0.008, 0.041, -0.289],
      [0.862, width + 0.005, 0.041, -0.316],
      [0.868, width + 0.005, 0.042, -0.316, 0, color],
      [0.877, width + 0.004, 0.041, -0.316, 0, color],
      [0.892, width - 0.007, 0.036, -0.318],
      [0.9, width - 0.035, 0.027, -0.32]
    ],
    { power: 0.36, count: 36 }
  )
  for (let i = 0; i < 4; i++) {
    const y = 0.533 + 0.078 * i
    upholstery.loft(
      i % 2 === 0 ? fabric : relief,
      0,
      [
        [-0.028, width - 0.041, 0.019],
        [0, width - 0.026, 0.024],
        [0.03, width - 0.04, 0.018]
      ],
      { origin: [0, y, -0.307 - 0.013 * i], power: 0.28, count: 18 }
    )
  }
  tubing.pipe(ink, 0, [-width, 0.321, -0.145], [width, 0.321, -0.145], 0.029)
  tubing.pipe(silver, 0, [-width, 0.386, 0.123], [width, 0.386, 0.123], 0.018)
  // One broad folding foot plate under both soles.
  const plate = width - 0.025
  tubing.loft(
    rubber,
    0,
    [
      [0.036, plate - 0.025, 0.133],
      [0.042, plate - 0.007, 0.143],
      [0.051, plate - 0.002, 0.148, 0, 0, color],
      [0.058, plate, 0.149],
      [0.062, plate - 0.007, 0.14]
    ],
    { origin: [0, 0, 0.404], power: 0.32, count: 24 }
  )
  for (let i = 0; i < 6; i++)
    tubing.pipe(ink, 0, [-plate + 0.023, 0.06, 0.303 + i * 0.041], [plate - 0.023, 0.06, 0.303 + i * 0.041], 0.002)
  for (const side of ['Left', 'Right']) {
    const s = side === 'Left' ? 1 : -1
    const rail = s * (width - 0.011)
    const axle: Point = [s * (width + 0.049), 0.321, -0.145]
    const caster: Point = [s * (width + 0.006), 0.0642, 0.219]
    const wheel = pivot('Wheel' + side, axle),
      front = pivot('Caster' + side, caster)
    ring(rubber, wheel, axle, 0.298, 0.023)
    ring(silver, wheel, axle, 0.275, 0.009)
    ring(color, wheel, [axle[0] + s * 0.016, axle[1], axle[2]], 0.289, 0.004)
    const handrim: Point = [axle[0] + 0.051 * s, axle[1], axle[2]]
    ring(silver, wheel, handrim, 0.263, 0.011)
    const hub = (joint: number, point: Point, radius: number) => {
      hardware.loft(
        silver,
        joint,
        [
          [-0.045, 0.65 * radius],
          [-0.038, radius],
          [0.014, radius],
          [0.027, 0.93 * radius, undefined, 0, 0, color],
          [0.033, 0.72 * radius],
          [0.035, 0.46 * radius, undefined, 0, 0, ink]
        ],
        { origin: point, along: [s, 0, 0], count: 24 }
      )
    }
    hub(wheel, axle, 0.047)
    for (let i = 0; i < 16; i++) {
      const t = (Math.PI * i) / 8
      const spoke = (angle: number, r: number, offset: number): Point => [
        axle[0] + s * offset,
        0.321 + r * Math.sin(angle),
        -0.145 + r * Math.cos(angle)
      ]
      hardware.pipe(
        i % 4 === 0 ? color : silver,
        wheel,
        spoke(t + 0.31, 0.032, 0.01),
        spoke(t, 0.273, 0),
        i % 4 === 0 ? 0.006 : 0.0033
      )
      if (i % 4 === 0) hardware.pipe(ink, wheel, spoke(t, 0.273, 0), spoke(t, 0.263, 0.052), 0.007)
    }
    hardware.pipe(silver, 0, [rail, 0.321, -0.145], axle, 0.023)
    ring(ink, front, caster, 0.048, 0.0162, 28)
    ring(color, front, caster, 0.032, 0.007, 26)
    hub(front, caster, 0.027)
    const fork: Point = [rail, 0.173, 0.21]
    tubing.pipe(ink, 0, fork, [caster[0] - s * 0.029, 0.0642, 0.219], 0.014)
    tubing.pipe(silver, 0, fork, [rail, 0.221, 0.21], 0.021)
    const nodes: Point[] = [
      [rail, 0.884, -0.315],
      [rail, 0.417, -0.245],
      [rail, 0.38, -0.208],
      [rail, 0.38, 0.127],
      [rail, 0.341, 0.177],
      [rail, 0.215, 0.213],
      [s * (plate + 0.016), 0.072, 0.285],
      [s * (plate - 0.012), 0.052, 0.338]
    ]
    nodes.forEach((point, i) => {
      if (i) tubing.pipe(i === 3 ? ink : color, 0, nodes[i - 1], point, 0.018)
      tubing.ellipsoid(i === 2 ? ink : color, 0, point, [0.019, 0.019, 0.019])
    })
    tubing.pipe(silver, 0, [rail, 0.318, -0.149], [rail, 0.368, 0.152], 0.011)
    tubing.pipe(ink, 0, [rail, 0.313, -0.143], [rail, 0.433, -0.245], 0.018)
    tubing.pipe(ink, 0, [rail, 0.84, -0.309], [rail, 0.856, -0.407], 0.022)
    tubing.ellipsoid(color, 0, [rail, 0.856, -0.407], [0.018, 0.018, 0.011])
  }
  armature.updateMatrixWorld(true)
  const skeleton = new Skeleton(bones)
  upholstery.stitch(scene, skeleton, 'Seat', 0.79)
  tubing.stitch(scene, skeleton, 'Chair', 0.33, 0.44)
  hardware.stitch(scene, skeleton, 'Spokes', 0.27, 0.67)
  const wheelMesh = new SkinnedMesh(
    mergeGeometries(tires)!,
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.54, metalness: 0.21 })
  )
  wheelMesh.bind(skeleton, new Matrix4())
  wheelMesh.name = 'Wheels'
  wheelMesh.frustumCulled = false
  scene.add(wheelMesh)
  for (const g of tires) g.dispose()
  poseChair(scene, 0, 'rest')
}
