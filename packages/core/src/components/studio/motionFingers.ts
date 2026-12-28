import { Quaternion, QuaternionKeyframeTrack, Vector3, type Object3D } from 'three'

export type HandShape = 'point' | 'peace' | 'fist' | 'thumbsUp' | 'thumbsDown' | 'open'
export type FingerKey = { shape: HandShape; amount: number }
export type FingerTimeline = (FingerKey | undefined)[][]

const digits = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const
type Digit = (typeof digits)[number]

// Directions in the hand's bind frame. +Y runs along the fingers, +Z
// toward the palm. The thumb starts on the -X side of a left hand.
// Angles are cumulative, so the final fingertip curves back into the palm.
function direction(shape: HandShape, digit: Digit, n: number, side: number, hand: Object3D) {
  const index = digit === 'Index'
  if (digit === 'Thumb') {
    if (shape === 'thumbsUp' || shape === 'thumbsDown') return new Vector3(-side, 0.16, 0.1)
    if (shape === 'open') return new Vector3(-side * 0.8, 1, 0.23)
    // Oppose across the curled fingers. Keep the thumb outside the fist.
    if (n === 0) {
      // Start just outside the index knuckle before crossing the palm.
      // The thumb base is inset on some rigs and already wide on others.
      const thumb = hand.getObjectByName(hand.name + 'Thumb1')!.position
      const index = hand.getObjectByName(hand.name + 'Index1')?.position
      const spread = index ? (index.x - thumb.x) / Math.max(0.01, index.y) : 0
      return new Vector3(spread - side * 0.155, 0.26, 0.33)
    }
    return n === 1 ? new Vector3(side * 0.2, 0.6, 0.77) : new Vector3(side * 0.96, 0.23, 0.07)
  }
  if (shape === 'open') {
    const spread = { Index: -0.21, Middle: -0.065, Ring: 0.075, Pinky: 0.255 }
    return new Vector3(side * spread[digit], 1, 0.03 * n)
  }
  if (shape === 'peace' && (index || digit === 'Middle'))
    return new Vector3(side * (index ? -0.25 : 0.22), 1, 0.025 * n)
  if (shape === 'point' && index) return new Vector3(0, 1, 0.01 * n)
  const bend = [1.35, 2.95, 3.97][n]
  return new Vector3(0, Math.cos(bend), Math.sin(bend))
}

// Align each segment in wrist space, preserving its measured length and
// bind roll. Adding the same fixed rotations to every skeleton would
// overcurl a partly bent scan and leave a relaxed starter hand half open.
function targets(hand: Object3D, digit: Digit, shape: HandShape, side: number) {
  const parent = new Quaternion()
  const poses: Quaternion[] = []
  for (let i = 0; i < 3; i++) {
    const bone = hand.getObjectByName(hand.name + digit + (i + 1))
    if (!bone) break
    const next = bone.getObjectByName(hand.name + digit + (i + 2))
    const q = parent.clone().multiply(bone.quaternion)
    const current = (next?.position.clone() ?? new Vector3(0, 1, 0)).normalize().applyQuaternion(q)
    const aim = direction(shape, digit, i, side, hand).normalize()
    q.premultiply(new Quaternion().setFromUnitVectors(current, aim)).normalize()
    poses.push(parent.clone().invert().multiply(q).normalize())
    parent.copy(q)
  }
  return poses
}

// Emit standard glTF joint rotations. A rig without articulated fingers
// retains the wrist gesture and simply skips the missing finger tracks.
export function fingerTracks(bones: Object3D[], times: Float32Array, hands: FingerTimeline) {
  const tracks: QuaternionKeyframeTrack[] = []
  for (const [i, keys] of hands.entries()) {
    const hand = bones[20 + i]
    const shapes = new Set<HandShape>()
    for (const key of keys) if (key) shapes.add(key.shape)
    if (!shapes.size) continue
    for (const digit of digits) {
      const poses = new Map([...shapes].map((shape) => [shape, targets(hand, digit, shape, i === 0 ? 1 : -1)] as const))
      for (let n = 0; n < 3; n++) {
        const joint = hand.getObjectByName(hand.name + digit + (n + 1))
        if (!joint) break
        const values = new Float32Array(times.length * 4)
        const q = new Quaternion()
        for (let f = 0; f < times.length; f++) {
          const key = keys[f]
          q.copy(joint.quaternion)
          if (key) q.slerp(poses.get(key.shape)![n], key.amount)
          q.normalize().toArray(values, f * 4)
        }
        tracks.push(new QuaternionKeyframeTrack(joint.name + '.quaternion', times, values))
      }
    }
  }
  return tracks
}
