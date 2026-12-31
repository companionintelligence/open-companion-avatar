import { Bone, Group, Matrix4, Scene, Skeleton, Vector3 } from 'three'
import type { Recipe } from './types'
import type { Point } from './tailor'

const fingers = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']

export function bodyRig(scene: Scene, recipe: Recipe) {
  const armature = new Group()
  armature.name = 'Armature'
  scene.add(armature)
  const bones: Bone[] = []
  // Define the biped in world space. For long bones the local Y axis
  // points toward the next joint. Palms face down, thumbs toward +Z.
  function joint(parent: number, name: string, point: Point, toward?: Point, lateral?: Point) {
    const bone = new Bone()
    bone.name = name
    bone.position.set(...point)
    if (toward && lateral) {
      const y = new Vector3(...toward).sub(bone.position).normalize()
      const z = new Vector3(...lateral).cross(y).normalize()
      const x = y.clone().cross(z)
      bone.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, y, z))
    } else if (parent >= 0) {
      bones[parent].getWorldQuaternion(bone.quaternion)
    }
    const owner = parent < 0 ? armature : bones[parent]
    owner.attach(bone)
    return bones.push(bone) - 1
  }

  const wide = 1 + recipe.build * 0.0026,
    thick = 1 + recipe.build * 0.0016
  const headScale = 1 + recipe.headSize * 0.0014
  const hips = joint(-1, 'Hips', [0, 0.85, 0])
  const spine = joint(hips, 'Spine', [0, 0.944, 0])
  const chest = joint(spine, 'Spine1', [0, 1.076, 0])
  const thorax = joint(chest, 'Spine2', [0, 1.19, 0])
  const neck = joint(thorax, 'Neck', [0, 1.31, 0])
  const head = joint(neck, 'Head', [0, 1.44, 0])
  joint(head, 'HeadTop_End', [0, 1.81, 0])

  const hipX = 0.091 * wide,
    shoulderX = 0.19 * wide,
    shoulderY = 1.267
  const elbowX = shoulderX + 0.254,
    wristX = elbowX + 0.219
  const sides = [1, -1].map((sign) => {
    const side = sign > 0 ? 'Left' : 'Right'
    joint(head, side + 'Eye', [
      sign *
        0.083 *
        headScale *
        (recipe.family === 'person' || recipe.family === 'elf' ? 1 + (recipe.faceWidth ?? 0) * 0.0014 : 1),
      1.59 + 0.02 * headScale,
      0.184 * headScale
    ])
    const armAxis: Point = [0, 0, -sign]
    const point = (r: number): Point => [r * sign, shoulderY, 0]
    const collar = joint(thorax, side + 'Shoulder', point(0.05), point(shoulderX), armAxis)
    const arm = joint(collar, side + 'Arm', point(shoulderX), point(elbowX), armAxis)
    const forearm = joint(arm, side + 'ForeArm', point(elbowX), point(wristX), armAxis)
    const hand = joint(forearm, side + 'Hand', point(wristX), point(wristX + 0.16), armAxis)
    const digits = fingers.map((digit, k) => {
      // All distances measured from the wrist. Each finger has its own
      // root, two bending joints and a terminal marker at the tip.
      const distance = [0.041, 0.095, 0.099, 0.094, 0.085][k]
      const base: Point = [
        sign * (wristX + distance),
        shoulderY - (k === 0 ? 0.011 : 0),
        [0.036, 0.0355, 0.0115, -0.0125, -0.035][k]
      ]
      const direction = new Vector3(sign, k === 0 ? -0.26 : -0.07, [1.3, 0.104, 0.012, -0.088, -0.2][k]).normalize()
      const length = [0.081, 0.081, 0.089, 0.08, 0.066][k]
      const at = (t: number): Point =>
        direction
          .clone()
          .multiplyScalar(t * length)
          .add(new Vector3(...base))
          .toArray()
      const fullName = side + 'Hand' + digit
      const first = joint(hand, fullName + '1', base, at(0.44), armAxis)
      const middle = joint(first, fullName + '2', at(0.44), at(0.74), armAxis)
      const end = joint(middle, fullName + '3', at(0.74), at(1), armAxis)
      joint(end, fullName + '4', at(1))
      return { base, along: direction.toArray(), length, first, middle, end }
    })

    const legAxis: Point = [-1, 0, 0]
    const x = sign * hipX
    const knee: Point = [x, 0.467, 0.011],
      ankle: Point = [x, 0.108, -0.017]
    const ball: Point = [x, 0.04, 0.112],
      toeTip: Point = [x, 0.036, 0.192]
    const thigh = joint(hips, side + 'UpLeg', [x, 0.838, 0], knee, legAxis)
    const shin = joint(thigh, side + 'Leg', knee, ankle, legAxis)
    const foot = joint(shin, side + 'Foot', ankle, ball, legAxis)
    const toe = joint(foot, side + 'ToeBase', ball, toeTip, legAxis)
    joint(toe, side + 'Toe_End', toeTip)
    return { sign, collar, arm, forearm, hand, digits, thigh, shin, foot, toe }
  })
  armature.updateMatrixWorld(true)
  const skeleton = new Skeleton(bones)
  return {
    skeleton,
    hips,
    spine,
    chest,
    thorax,
    neck,
    head,
    wide,
    thick,
    hipX,
    shoulderX,
    shoulderY,
    elbowX,
    wristX,
    sides
  }
}
export type Rig = ReturnType<typeof bodyRig>
export type Side = Rig['sides'][number]
