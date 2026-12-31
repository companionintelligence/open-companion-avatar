import { Euler, MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from 'three'
import { armAt, reachOffset, type ArmCue } from './motionArms'
import type { strikeAt } from './motionStrike'

// The source skeleton ends at the wrist. Build the avatar's own palm basis
// from its knuckles. Fingers point up and slightly forward, thumbs face in
// towards the chest and the palms face each other.
function palmRotation(hand: Object3D, heading: Quaternion) {
  const knuckle = (finger: string) => hand.getObjectByName(hand.name + finger + '1')?.position.clone()
  const index = knuckle('Index'),
    pinky = knuckle('Pinky'),
    middle = knuckle('Middle')
  const target = heading.clone().multiply(
    new Quaternion().setFromEuler(
      // local X points back, local Y up and forward
      new Euler(0, Math.PI / 2, 0.45, 'YXZ')
    )
  )
  if (!index || !pinky || !middle) return target
  const up = middle.normalize()
  const thumb = index.sub(pinky)
  thumb.addScaledVector(up, -thumb.dot(up)).normalize()
  const basis = new Matrix4().makeBasis(thumb, up, new Vector3().crossVectors(thumb, up))
  return target.multiply(new Quaternion().setFromRotationMatrix(basis).invert())
}

// Two-bone reach with the elbows down and out. Solve in world coordinates
// so both wrists meet in front of the same moving chest, even on turns.
export function clap(bones: Object3D[], heading: Quaternion, opening: number, strength: number, overhead = false) {
  const scale = bones[0].parent!.getWorldScale(new Vector3()).x
  const center = bones[16].getWorldPosition(new Vector3()).lerp(bones[17].getWorldPosition(new Vector3()), 0.5)
  for (const i of [16, 17]) {
    const upper = bones[i]
    const side = i === 16 ? 1 : -1
    const ray = new Vector3(side * (0.021 + 0.21 * opening), overhead ? 0.383 : -0.115, overhead ? 0.09 : 0.36)
      .applyQuaternion(heading)
      .multiplyScalar(scale)
      .add(center)
      .sub(upper.getWorldPosition(new Vector3()))
    aimHand(bones, i, heading, ray, strength)
  }
}

function aimHand(
  bones: Object3D[],
  i: number,
  heading: Quaternion,
  ray: Vector3,
  strength: number,
  extend?: number,
  orientation?: Quaternion,
  elbowRest?: Quaternion
) {
  const scale = bones[0].parent!.getWorldScale(new Vector3()).x
  const upper = bones[i],
    lower = bones[i + 2],
    hand = bones[i + 4],
    side = i === 16 ? 1 : -1
  const a = lower.position.length() * scale,
    b = hand.position.length() * scale
  const d = MathUtils.clamp(ray.length(), Math.abs(a - b) + 0.0001, a + b - 0.0001)
  const axis = ray.normalize()
  const pole = new Vector3(side * (extend === undefined ? 0.9 : 0.24), -0.92, -0.28).applyQuaternion(heading)
  pole.addScaledVector(axis, -pole.dot(axis)).normalize()
  const along = (a * a - b * b + d * d) / (2 * d)
  const elbow = axis
    .clone()
    .multiplyScalar(along)
    .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)))
  const align = (q: Quaternion, child: Object3D, direction: Vector3) => {
    const from = child.position.clone().normalize().applyQuaternion(q)
    return q.premultiply(new Quaternion().setFromUnitVectors(from, direction.normalize()))
  }
  const shoulder = align(upper.getWorldQuaternion(new Quaternion()), lower, elbow.clone())
  const wrist = axis.multiplyScalar(d).sub(elbow).normalize()
  // A generated arm swing can point almost opposite to a requested
  // guard. Align from the fitted elbow, avoiding unstable wrist roll.
  const from = elbowRest ? shoulder.clone().multiply(elbowRest) : lower.getWorldQuaternion(new Quaternion())
  const forearm = align(from, hand, wrist)
  const palm =
    orientation ?? (extend === undefined ? palmRotation(hand, heading) : straightWrist(heading, wrist, side, extend))
  const blend = (bone: Object3D, parent: Quaternion, world: Quaternion) =>
    bone.quaternion.slerp(parent.clone().invert().multiply(world), strength)
  blend(upper, upper.parent!.getWorldQuaternion(new Quaternion()), shoulder)
  blend(lower, shoulder, forearm)
  blend(hand, forearm, palm)
}

// Keep the wrist aligned with the forearm. Rotate the palm from the
// guard position toward the floor while the arm extends.
function straightWrist(heading: Quaternion, wrist: Vector3, side: number, extend: number) {
  const palm = new Vector3(-side * 0.55 * (1 - extend), -0.3 - 0.7 * extend, -(1 - extend))
    .applyQuaternion(heading)
    .projectOnPlane(wrist)
    .normalize()
  const across = new Vector3().crossVectors(wrist, palm)
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(across, wrist, palm))
}

export function armStrike(bones: Object3D[], heading: Quaternion, punch: boolean, beat: ReturnType<typeof strikeAt>) {
  const scale = bones[0].parent!.getWorldScale(new Vector3()).x
  for (const side of [0, 1]) {
    const i = 16 + side
    const sign = side === 0 ? 1 : -1
    const length = (bones[i + 2].position.length() + bones[i + 4].position.length()) * scale
    const extend = side === beat.side ? beat.extend : 0
    const ray = reachOffset(sign, punch, extend, side === beat.side ? beat.forward : beat.guard)
      .multiplyScalar(length)
      .applyQuaternion(heading)
    aimHand(bones, i, heading, ray, beat.blend, extend)
  }
}

// Apply after steering and stance fitting. The final shoulder pose is
// needed for independent wrist targets through a pivot, squat or kick.
export function gestureArm(
  bones: Object3D[],
  rest: Quaternion[],
  heading: Quaternion,
  cue: ArmCue,
  frame: number,
  frames: number,
  fps: number
) {
  const beat = armAt(cue, frame, frames, fps)
  if (!beat || !beat.blend) return
  const i = cue.side === 'left' ? 16 : 17
  const scale = bones[0].parent!.getWorldScale(new Vector3()).x
  const length = (bones[i + 2].position.length() + bones[i + 4].position.length()) * scale
  const ray = beat.offset.multiplyScalar(length).applyQuaternion(heading)
  // Follow a continuous palm arc while lifting. A fixed palm normal
  // would cross the moving forearm and turn the wrist over at mid-lift.
  const orientation = beat.wrist
    ? heading.clone().multiply(beat.wrist)
    : beat.pitch !== undefined
      ? heading.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), beat.pitch))
      : beat.swing !== undefined
        ? heading.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), beat.swing))
        : undefined
  aimHand(bones, i, heading, ray, beat.blend, beat.extend, orientation, rest[i + 2])
  return beat.pose
}
