import { Matrix4, Object3D, Quaternion, QuaternionLinearInterpolant, Vector3 } from 'three'
import { handcraftClips, handcraftTracks, type HandClip } from '../../../studio/handcraft'

type Side = 'Left' | 'Right'
export type ContactGesture =
  | 'Wave'
  | 'Point'
  | 'Beckon'
  | 'Approve'
  | 'Fidget'
  | 'Pinch'
  | 'Cup'
  | 'Handle'
  | 'ReceiveRing'
  | 'OfferRing'
  | 'HelpLift'

/** Target is a point on the object in world space. Grip controls the fingers
 * independently of arm weight, so a hand can arrive before it closes. */
export type ContactCue = {
  target: readonly [number, number, number]
  hand: Side
  gesture: ContactGesture
  progress: number
  weight: number
  grip: number
}
type Fingers = Omit<ContactCue, 'target'>

const clips = new Map<string, HandClip>()
const pending = new Map<string, Promise<void>>()
export function installContactGestures(buffer: ArrayBuffer) {
  for (const clip of handcraftClips(buffer)) clips.set(clip.name, clip)
}

export function loadContactGestures(url = '/assets/animations/handcraft-grips.glb'): Promise<void> {
  let loading = pending.get(url)
  if (!loading) {
    loading = fetch(url, { mode: 'same-origin' })
      .then(async (response) => {
        if (response.ok) installContactGestures(await response.arrayBuffer())
        else pending.delete(url)
      })
      .catch(() => {
        // The arm and palm still track their targets with the base animation's fingers.
        pending.delete(url)
      })
    pending.set(url, loading)
  }
  return loading
}

const unit = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0)

// Open and settled phases in the shipped clips. A handoff holds the grip across
// the ownership change instead of replaying the clip's release during travel.
const grasps: Partial<Record<ContactGesture, readonly [number, number]>> = {
  Handle: [0.175, 0.42],
  Pinch: [0.2, 0.45],
  Cup: [0.215, 0.45],
  ReceiveRing: [0.3, 0.51],
  OfferRing: [0.75, 0.48],
  HelpLift: [0.29, 0.46]
}

const digitNames = ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'] as const

/** The live cast uses Biped's Finger0 (thumb) through Finger4 (little finger).
 * Take a small bind-pose copy in the Studio retargeter's order. Do not rename
 * real bones or let the animated curl of a previous frame become the bind. */
function bindFingers(hand: Object3D, side: Side, biped: boolean) {
  const roots: Object3D[] = []
  const bones: Object3D[] = []
  const reference = new Object3D()
  reference.name = side + 'Hand'
  for (const [i, digit] of digitNames.entries()) {
    let parent = reference
    let live = hand
    for (let j = 0; j < 3; j++) {
      const name = reference.name + digit + (j + 1)
      const key = biped ? 'Bip01_' + side[0] + '_Finger' + ((i + 1) % 5) + (j || '') : name
      const bone = live.children.find((child) => child.name === key)
      if (!bone) return
      bones.push(bone)
      if (j === 0) roots.push(bone)
      const copy = new Object3D()
      copy.name = name
      copy.position.copy(bone.position)
      copy.quaternion.copy(bone.quaternion)
      parent.add(copy)
      parent = copy
      live = bone
    }
    // Biped omits the terminal marker and extends the distal bone along +X.
    if (biped) {
      const end = new Object3D()
      end.name = parent.name.slice(0, -1) + '4'
      end.position.x = 0.02
      parent.add(end)
    }
  }
  const x = roots[1].position.clone().add(roots[2].position).normalize()
  const y = roots[0].position.clone().sub(roots[3].position).normalize()
  const z = new Vector3().crossVectors(x, y)
  if (z.lengthSq() < 0.01) return
  z.normalize()
  y.crossVectors(z, x)
  const palm = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z))
  const size = roots[1].position.length()
  const gestures = new WeakMap<HandClip, QuaternionLinearInterpolant[]>()
  const rotation = new Quaternion()
  function pose(cue: Fingers) {
    const clip = clips.get(cue.gesture + (side === 'Left' ? '_l' : '_r'))
    if (!clip) return
    let curves = gestures.get(clip)
    if (!curves) {
      curves = handcraftTracks(clip, reference, 1).map(
        (track) => new QuaternionLinearInterpolant(track.times, track.values, 4)
      )
      gestures.set(clip, curves)
    }
    const range = grasps[cue.gesture]
    const t = range ? range[0] + (range[1] - range[0]) * unit(cue.grip) : unit(cue.progress)
    for (let i = 0; i < curves.length; i++)
      bones[i].quaternion.slerp(rotation.fromArray(curves[i].evaluate(t)).normalize(), unit(cue.weight))
  }
  return { bones, palm, size, pose }
}

function bindArm(root: Object3D, side: Side) {
  const prefix = 'Bip01_' + side[0] + '_'
  const biped = !!root.getObjectByName(prefix + 'Hand')
  const upper = root.getObjectByName(biped ? prefix + 'UpperArm' : side + 'Arm')
  const lower = root.getObjectByName(biped ? prefix + 'Forearm' : side + 'ForeArm')
  const hand = root.getObjectByName(biped ? prefix + 'Hand' : side + 'Hand')
  if (!upper || !lower || !hand) return
  const fingers = bindFingers(hand, side, biped)
  if (!fingers) return
  const bones = [upper, lower, hand, ...fingers.bones]
  const before = bones.map((bone) => bone.quaternion.clone())
  let active = false
  const restore = () => {
    if (active) for (let i = 0; i < bones.length; i++) bones[i].quaternion.copy(before[i])
    active = false
  }
  const sign = side === 'Left' ? 1 : -1
  const inversePalm = fingers.palm.clone().invert()
  const inverseBind = hand.quaternion.clone().invert()
  const forearmAxis = hand.position.clone().normalize()
  const shoulder = new Vector3(),
    elbow = new Vector3(),
    wrist = new Vector3(),
    direction = new Vector3()
  const original = new Vector3(),
    desired = new Vector3(),
    pole = new Vector3(),
    contact = new Vector3()
  const x = new Vector3(),
    y = new Vector3(),
    z = new Vector3(),
    up = new Vector3()
  const basis = new Matrix4()
  const facing = new Quaternion(),
    palm = new Quaternion(),
    local = new Quaternion(),
    swing = new Quaternion()

  function swingTo(bone: Object3D, child: Object3D, pivot: Vector3, end: Vector3) {
    // Rotate in the parent's coordinates. Bone roll, bind axis and actor yaw
    // vary even between skins sharing a single set of animation clips.
    bone.parent!.getWorldQuaternion(local).invert()
    child.getWorldPosition(original).sub(pivot).normalize().applyQuaternion(local)
    desired.subVectors(end, pivot).normalize().applyQuaternion(local)
    bone.quaternion.premultiply(swing.setFromUnitVectors(original, desired)).normalize()
  }

  function bend(d: number, a: number, b: number) {
    const length = Math.min(a + b - 0.0001, Math.max(Math.abs(a - b) + 0.0001, d))
    const along = (a * a - b * b + length * length) / (2 * length)
    const height = Math.sqrt(Math.max(0, a * a - along * along))
    pole.set(sign * 0.52, -1, -0.28).applyQuaternion(facing)
    pole.addScaledVector(direction, -pole.dot(direction))
    if (pole.lengthSq() < 1e-6) pole.set(sign, 0, 0).applyQuaternion(facing).cross(direction)
    elbow.copy(shoulder).addScaledVector(direction, along).addScaledVector(pole.normalize(), height)
    wrist.copy(shoulder).addScaledVector(direction, length)
  }

  const solve = (cue: Fingers, target: ContactCue['target']) => {
    const weight = unit(cue.weight)
    root.getWorldQuaternion(facing)
    upper.getWorldPosition(shoulder)
    lower.getWorldPosition(elbow)
    hand.getWorldPosition(wrist)
    const a = elbow.distanceTo(shoulder)
    const b = wrist.distanceTo(elbow)
    if (Math.min(a, b) < 0.001) return
    const size = fingers.size
    const scale = hand.getWorldScale(x).x
    const length = direction.fromArray(target).sub(shoulder).length()
    if (length < 0.0001) return
    direction.normalize()
    // Estimate the forearm's approach to avoid a locked wrist on a bent arm.
    // Then offset by the grasp centre and solve again to meet the actual prop.
    bend(length - size * scale, a, b)
    x.subVectors(wrist, elbow).normalize().lerp(direction, 0.25).normalize()
    up.set(0, 1, 0).applyQuaternion(facing)
    if (cue.gesture === 'Wave') {
      x.copy(up)
      up.set(-sign, 0, 0).applyQuaternion(facing)
    } else if (Math.abs(up.dot(x)) > 0.98) {
      up.set(0, 0, -Math.sign(up.dot(x))).applyQuaternion(facing)
    }
    z.crossVectors(x, up).normalize()
    y.crossVectors(z, x)
    palm.setFromRotationMatrix(basis.makeBasis(x, y, z))
    if (cue.gesture === 'HelpLift' || cue.gesture === 'Beckon')
      palm.premultiply(swing.setFromAxisAngle(x, -sign * Math.PI * 0.46))
    // Offsets in palm lengths along the fingers, across to the thumb and
    // towards the palm surface. The contact point stays fixed as fingers close.
    if (cue.gesture === 'Pinch') contact.set(1.3, 0.27, 0.53 * sign)
    else if (cue.gesture === 'Point') contact.set(1.85, 0.24, 0)
    else if (grasps[cue.gesture]) contact.set(1.08, 0.035, 0.37 * sign)
    else contact.set(0.79, 0, 0)
    contact.multiplyScalar(size).applyQuaternion(fingers.palm)
    palm.multiply(inversePalm)
    direction.fromArray(target).sub(shoulder).sub(original.copy(contact).multiplyScalar(scale).applyQuaternion(palm))
    const d = direction.length()
    if (d < 0.0001) return
    direction.normalize()
    bend(d, a, b)
    swingTo(upper, lower, shoulder, elbow)
    swingTo(lower, hand, elbow, wrist)
    hand.quaternion.copy(hand.parent!.getWorldQuaternion(local).invert().multiply(palm)).normalize()
    // A palm-up lift turns the forearm. Move the axial part of the wrist's
    // rotation there without moving the wrist centre or changing world grip.
    if (hand.parent === lower) {
      local.copy(hand.quaternion).multiply(inverseBind)
      const projection = forearmAxis.dot(original.set(local.x, local.y, local.z))
      original.copy(forearmAxis).multiplyScalar(projection)
      swing.set(original.x, original.y, original.z, local.w).normalize()
      lower.quaternion.multiply(swing)
      hand.quaternion.premultiply(swing.invert())
    }
    for (let i = 0; i < 3; i++) bones[i].quaternion.slerp(before[i], 1 - weight)
  }

  return {
    restore,
    pose(cue: Fingers, target?: ContactCue['target']) {
      restore()
      if (!unit(cue.weight)) return
      for (let i = 0; i < bones.length; i++) before[i].copy(bones[i].quaternion)
      active = true
      if (target?.every(Number.isFinite)) solve(cue, target)
      fingers.pose(cue)
    },
    point(out: Vector3) {
      return hand.localToWorld(out.copy(contact))
    }
  }
}

/** Create once before the mixer first animates the cloned skin. Restore before
 * the next mixer update, then apply the current frame's cues after placement. */
export function createContactRig(root: Object3D) {
  const arms = { Left: bindArm(root, 'Left'), Right: bindArm(root, 'Right') }
  return {
    restore() {
      arms.Left?.restore()
      arms.Right?.restore()
    },
    apply(cue: ContactCue) {
      arms[cue.hand]?.pose(cue, cue.target)
    },
    fingers(cue: Fingers) {
      arms[cue.hand]?.pose(cue)
    },
    contactPoint(side: Side, out: Vector3) {
      return arms[side]?.point(out)
    }
  }
}
