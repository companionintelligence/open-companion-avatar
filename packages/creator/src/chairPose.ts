import { Bone, Quaternion, SkinnedMesh, Vector3, type Object3D } from 'three'
import type { Pose } from './motion'

const x = new Vector3(1, 0, 0),
  y = new Vector3(0, 1, 0),
  z = new Vector3(0, 0, 1)
const rotate = (axis: Vector3, radians: number) => new Quaternion().setFromAxisAngle(axis, radians)

// Read the original T-pose rotations from inverse bind matrices. The visible
// starting pose of a reopened GLB is already seated.
function controller(scene: Object3D) {
  const joints = new Map<string, Bone>(),
    bind = new Map<string, Quaternion>()
  scene.traverse((node) => {
    if (node instanceof Bone) joints.set(node.name, node)
    if (node instanceof SkinnedMesh) {
      const { bones, boneInverses } = node.skeleton
      bones.forEach((bone, i) => {
        if (!bind.has(bone.name)) bind.set(bone.name, new Quaternion().setFromRotationMatrix(boneInverses[i]).invert())
      })
    }
  })
  const get = (name: string) => joints.get(name)!
  if (!get('ChairFrame')) return
  const hips = get('Hips')
  const palmX = Math.abs(get('WheelLeft').position.x) + 0.051
  function turn(name: string, delta: Quaternion, parent: Quaternion) {
    const world = delta.clone().multiply(bind.get(name)!)
    get(name).quaternion.copy(parent).invert().multiply(world)
    return world
  }
  function pose(seconds: number, action: Pose) {
    const roll = action === 'walk'
    const phase = roll ? (seconds * Math.PI * 2) / 1.2 : 0
    const greet = action === 'wave' ? Math.min(1, 1.42 * (1 - Math.cos((seconds * Math.PI * 2) / 3))) : 0
    const lift = greet * greet * (3 - 2 * greet)
    const extension = roll ? Math.max(0, -Math.sin(phase)) : 0
    hips.position.set(0, 0.564, -0.12)
    hips.quaternion.identity()
    if (roll) get('Spine2').quaternion.copy(rotate(x, 0.068 + 0.065 * Math.sin(phase)))
    if (action === 'rest') get('Spine2').quaternion.identity()
    scene.updateMatrixWorld(true)
    const trunk = scene.getWorldQuaternion(new Quaternion()).invert()
    const inverse = get('ChairFrame').parent!.matrixWorld.clone().invert()
    for (const side of ['Left', 'Right']) {
      const s = side === 'Left' ? 1 : -1,
        wave = s < 0 ? lift : 0
      get('Wheel' + side).rotation.x = phase
      get('Caster' + side).rotation.x = 5 * phase
      const thigh = turn(side + 'UpLeg', rotate(x, -1.457), hips.quaternion)
      const shin = turn(side + 'Leg', rotate(x, -0.308), thigh)
      turn(side + 'Foot', new Quaternion(), shin)
      // Solve the two links from the shoulder to the grip in armature
      // coordinates. On release, fingers clear the moving rim to the outside.
      const arm = get(side + 'Arm')
      const from = arm.getWorldPosition(new Vector3()).applyMatrix4(inverse)
      const target = new Vector3(s * 0.147, 0.711, 0.081)
      if (roll) {
        const dz = -0.131 * Math.cos(phase)
        target.set(
          s * (palmX + 0.009 + 0.04 * extension),
          0.321 + Math.sqrt(0.263 ** 2 - dz ** 2) + 0.049 + 0.047 * extension,
          -0.207 + dz
        )
      }
      if (wave) target.lerp(new Vector3(s * 0.424, 1.115, -0.045), wave)
      const reach = target.sub(from)
      const a = get(side + 'ForeArm').position.length(),
        b = get(side + 'Hand').position.length()
      const distance = Math.min(reach.length(), a + b - 1e-5)
      reach.normalize()
      const offset = new Vector3(s * 0.15, -0.208, -0.21)
      offset.addScaledVector(reach, -reach.dot(offset)).normalize()
      const along = (a * a - b * b + distance * distance) / (2 * distance)
      const elbow = reach
        .clone()
        .multiplyScalar(along)
        .addScaledVector(offset, Math.sqrt(Math.max(0, a * a - along * along)))
      const fore = reach.multiplyScalar(distance).sub(elbow)
      const direction = new Vector3(s, 0, 0)
      const parent = trunk.clone().multiply(arm.parent!.getWorldQuaternion(new Quaternion()))
      const upper = turn(side + 'Arm', new Quaternion().setFromUnitVectors(direction, elbow.normalize()), parent)
      const wrist = turn(side + 'ForeArm', new Quaternion().setFromUnitVectors(direction, fore.normalize()), upper)
      const open = rotate(x, roll ? 0.19 - 0.39 * Math.cos(phase) : 0.41).multiply(
        rotate(y, -s * (roll ? Math.PI / 2 : 1.83))
      )
      const hello = rotate(z, s * (Math.PI / 2 + 0.223 * Math.sin((seconds * 8 * Math.PI) / 3))).multiply(
        rotate(x, -Math.PI / 2)
      )
      turn(side + 'Hand', open.slerp(hello, wave), wrist)
      const amount = roll ? 0.46 * (1 - extension) : 0.114 * (1 - wave)
      const flex = rotate(z, -s * amount)
      for (const digit of ['Index', 'Middle', 'Ring', 'Pinky']) {
        for (let i = 1; i <= 3; i++) {
          const name = side + 'Hand' + digit + i
          const finger = get(name)
          const base = bind.get(finger.parent!.name)!
          finger.quaternion.copy(base).invert().multiply(flex).multiply(bind.get(name)!)
        }
      }
    }
    scene.updateMatrixWorld(true)
  }
  return pose
}

const poses = new WeakMap<Object3D, ReturnType<typeof controller>>()
export function poseChair(scene: Object3D, seconds: number, pose: Pose) {
  if (!poses.has(scene)) poses.set(scene, controller(scene))
  poses.get(scene)?.(seconds, pose)
}
