import {
  AnimationClip,
  Bone,
  MathUtils,
  Quaternion,
  QuaternionKeyframeTrack,
  SkinnedMesh,
  Vector3,
  VectorKeyframeTrack,
  type Object3D,
  type KeyframeTrack,
} from 'three'
import { acting, direct, gestureSide } from './acting'
import type { Take } from './performanceModel'

const names = [
  'Hips',
  'LeftUpLeg',
  'RightUpLeg',
  'Spine',
  'LeftLeg',
  'RightLeg',
  'Spine1',
  'LeftFoot',
  'RightFoot',
  'Spine2',
  'LeftToeBase',
  'RightToeBase',
  'Neck',
  'LeftShoulder',
  'RightShoulder',
  'Head',
  'LeftArm',
  'RightArm',
  'LeftForeArm',
  'RightForeArm',
  'LeftHand',
  'RightHand',
]
const armJoints = [16, 17, 18, 19]
const bonesOf = (root: Object3D) =>
  names.map((name) => {
    const b = root.getObjectByName(name)
    if (!(b instanceof Bone)) throw Error('The motion needs a fitted human.')
    return b
  })
function aim(bone: Bone, tip: Bone, dir: Vector3) {
  if (dir.lengthSq() < 1e-7) return
  dir.normalize().applyQuaternion(bone.parent!.getWorldQuaternion(new Quaternion()).invert())
  bone.quaternion.setFromUnitVectors(tip.position.clone().normalize(), dir)
}
export function poseArms(root: Object3D, vectors: number[]) {
  const bones = bonesOf(root)
  armJoints.forEach((j, i) => aim(bones[j], bones[j + 2], new Vector3().fromArray(vectors, i * 3)))
  root.updateMatrixWorld(true)
}

// A shared hip translation cannot remove opposing errors when both feet
// support the body. Swing each leg by its small remaining horizontal error,
// keeping knee flexion and foot orientation intact. For an almost horizontal
// leg the correction is poorly conditioned, so leave high kicks alone.
function plant(bones: Bone[], side: number, shift: Vector3) {
  if (shift.lengthSq() < 1e-10) return
  const parent = bones[0].parent!
  const thigh = bones[1 + side],
    foot = bones[7 + side]
  const local = (b: Bone) => parent.worldToLocal(b.getWorldPosition(new Vector3()))
  const from = local(foot).sub(local(thigh))
  if (from.y > -0.28) return
  const to = from.clone().add(shift)
  const vertical = from.lengthSq() - to.x * to.x - to.z * to.z
  if (vertical < 0.04) return
  to.y = -Math.sqrt(vertical)
  const swing = new Quaternion().setFromUnitVectors(from.normalize(), to.normalize())
  const sole = foot.getWorldQuaternion(new Quaternion())
  const hips = bones[0].quaternion
  thigh.quaternion.premultiply(hips.clone().invert().multiply(swing).multiply(hips))
  foot.quaternion.copy(foot.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(sole))
}

// Bind the local model's 22 joints to this person's actual segment lengths.
// Positions are world-space in metres. Core rotations use local xyzw.
export function perform(root: Object3D, take: Take) {
  const { joints, rotation, frames, words, starts, contacts } = take
  const parts = words.map((word) => {
    const text = word.toLowerCase()
    const requested = gestureSide(text)
    return {
      text,
      active: (side: string) =>
        !requested || requested === 'both' || side.toLowerCase() === requested,
    }
  })
  const bones = bonesOf(root),
    hips = bones[0]
  const original = bones.map((b) => b.quaternion.clone()),
    origin = hips.position.clone()
  const scale = origin.y / 0.94
  // A height edit scales the armature, not local hip translations. Evaluate
  // contact in parent space or a tall actor over-corrects each foot plant.
  const parent = hips.parent!
  const heightScale = parent.getWorldScale(new Vector3()).y / root.getWorldScale(new Vector3()).y
  const shoes = root.getObjectByName('Footwear') ?? root.getObjectByName('Wolf3D_Outfit_Footwear')
  if (!(shoes instanceof SkinnedMesh)) throw Error('No shoe surface on this model.')
  const verts = shoes.geometry.attributes.position
  const sole = Array.from({ length: verts.count }, (_, i) => i).filter((i) => verts.getY(i) < 0.076)
  const pos = new Float32Array((frames + 1) * 3)
  const times = Float32Array.from({ length: frames + 1 }, (_, i) => i / 20)
  const keys = bones.map(() => new Float32Array(times.length * 4))
  const down = new Vector3(),
    point = new Vector3(),
    arm = new Vector3(),
    q = new Quaternion()
  const source = bones.map(() => new Vector3())
  const pin = [new Vector3(), new Vector3()]
  const contact = [-1, -1]
  const correction = [new Vector3(), new Vector3()]
  const slide = [new Vector3(), new Vector3()]
  const offset = new Vector3()
  const rotations = [0, 3, 6, 9]
  const twist = new Quaternion(),
    chest = new Quaternion(),
    neckHeading = new Quaternion()
  const axis = new Vector3(1, 0, 0)
  let upright = 0
  const tracked = [...rotations, 12, 1, 2, 4, 5, 7, 8, 13, 14, 16, 17, 18, 19, 20, 21]
  const box = (n: number) => Math.max(0, Math.min(frames - 1, n))
  const lower = [1, 2, 4, 5]
  let block = 0
  try {
    for (let f = 0; f < frames; f++) {
      if (f >= starts[block + 1]) block++
      const { text, active } = parts[block]
      // Opposite arm vectors can interpolate through zero and turn an
      // elbow by a half-turn in one frame. Bound the angular step on the
      // local joint instead, then solve its children from the eased pose.
      function ease(j: number, limit: number) {
        if (!f) return
        const next = bones[j].quaternion
        q.fromArray(keys[j], 4 * f - 4).normalize()
        if (q.angleTo(next) > limit) next.copy(q.rotateTowards(next, limit))
      }
      // A short symmetric filter dampens landmark noise. Keep stance landmarks
      // exact. At action boundaries use a wider bridge for the upper body.
      const bridge = f - starts[block] < 2 || starts[block + 1] - f < 3
      for (let j = 0; j < 22; j++) {
        const a = source[j].fromArray(joints, 66 * f + 3 * j)
        if (j > 0 && j < 12) continue
        const w = j > 11 && bridge ? 0.3 : 0.17
        a.multiplyScalar(1 - 2 * w)
        for (const n of [box(f - 1), box(f + 1)])
          a.addScaledVector(point.fromArray(joints, 66 * n + 3 * j), w)
      }
      const h = source[0]
      hips.position
        .copy(origin)
        .addScaledVector(point.set(h.x - joints[0], h.y - 0.94, h.z - joints[2]), scale)
      // Remove excessive backward lean in everyday upright gestures. Let
      // explicit inclines, acrobatics and changes of level use the full tilt.
      const level =
        /walk|step|wave|waving|greet|hello|stand|nod|smil/.test(text) &&
        !/bend|bow|lean|squat|crouch|kneel|sit|jump|hop|climb|lie|fall|kick|reach|dance|run|throw/.test(
          text,
        )
      upright += (Number(level) - upright) * (f ? 0.3 : 1)
      for (const j of rotations) {
        const i = f * 88 + 4 * j
        const r = bones[j].quaternion.fromArray(rotation, i).normalize()
        twist.set(0, r.y, 0, r.w).normalize()
        r.slerp(twist, upright * (j === 0 ? 0.56 : 0.72))
        if (f && j !== 0) r.slerp(q.fromArray(keys[j], 4 * f - 4), bridge ? 0.34 : 0.17)
      }
      // Source joint 15 sits forward of the neck. Its parent rotation
      // includes a large bind-space offset that the fitted rig lacks.
      // Work in chest space and retain only the change in head pitch.
      bones[9].getWorldQuaternion(chest)
      const forward = arm
        .subVectors(source[15], source[12])
        .normalize()
        .applyQuaternion(chest.invert())
      const pitch = Math.atan2(forward.z, forward.y) - 0.42
      const neck = bones[12].quaternion
      const heading = Math.max(-0.32, Math.min(0.32, forward.x * 0.75))
      neckHeading.setFromAxisAngle(point.set(0, 1, 0), heading)
      neck
        .copy(original[12])
        .multiply(neckHeading)
        .multiply(
          q.setFromAxisAngle(axis, Math.max(-0.48, Math.min(0.53, pitch)) * (1 - 0.77 * upright)),
        )
      if (f) neck.slerp(q.fromArray(keys[12], 4 * f - 4), 0.38)
      for (const j of [...lower, 13, 14, ...armJoints]) {
        const next = j + (j < 16 ? 3 : 2)
        aim(bones[j], bones[next], arm.subVectors(source[next], source[j]))
        if (j >= 13) ease(j, j < 16 ? 0.43 : 0.72)
      }
      for (const side of [0, 1]) {
        const k = 7 + side
        const d = point.subVectors(source[k + 3], source[k]).normalize()
        const angle = Math.atan2(d.x, d.z),
          roll = -Math.asin(Math.max(-1, Math.min(1, d.y))) - 0.42
        const foot = bones[k]
        foot.parent!.getWorldQuaternion(q).invert()
        foot.rotation.set(roll, angle, 0, 'YXZ')
        foot.quaternion.premultiply(q)
        const hand = bones[20 + side]
        hand.quaternion.copy(original[20 + side])
        if (/wav(e|ing)|greet|hello/.test(text) && active(side === 0 ? 'left' : 'right')) {
          const reach = Math.max(0, Math.min(1, (source[20 + side].y - h.y - 0.33) * 4))
          const sign = side === 0 ? 1 : -1
          const lift = 0.26 * Math.sin((f - starts[block]) * 0.51)
          const palm = new Quaternion().setFromAxisAngle(arm.set(0, 0, 1), sign * lift)
          hand.parent!.getWorldQuaternion(q)
          const heading = arm.subVectors(source[16], source[17])
          palm.premultiply(
            new Quaternion().setFromAxisAngle(
              point.set(0, 1, 0),
              Math.atan2(-heading.z, heading.x),
            ),
          )
          const fadeIn = MathUtils.smoothstep(f - starts[block], 0, 4)
          const fadeOut = MathUtils.smoothstep(starts[block + 1] - f, 0, 5)
          hand.quaternion.slerp(q.invert().multiply(palm), reach * fadeIn * fadeOut)
        }
        ease(20 + side, 0.62)
      }
      root.updateMatrixWorld(true)
      // The model marks ankle and toe support independently. On heel
      // lift the pivot moves to the toe. Start a new pin on each change.
      down.set(0, 0, 0)
      let count = 0
      for (const side of [0, 1]) {
        const at = 4 * f + 2 * side
        const key = contacts[at] ? 7 + side : contacts[at + 1] ? 10 + side : -1
        if (key !== -1) {
          parent.worldToLocal(bones[key].getWorldPosition(point))
          if (key !== contact[side]) pin[side].copy(point).add(offset).add(slide[side])
          down.add(correction[side].subVectors(pin[side], point).setY(0))
          count++
        }
        contact[side] = key
      }
      if (count) offset.copy(down).divideScalar(count)
      hips.position.x += offset.x
      hips.position.z += offset.z
      for (const side of [0, 1]) {
        if (contact[side] !== -1)
          slide[side].subVectors(correction[side], offset).clampLength(0, 0.045)
        else slide[side].multiplyScalar(0.53)
        plant(bones, side, slide[side])
      }
      root.updateMatrixWorld(true)
      let floor = Infinity
      for (const v of sole)
        floor = Math.min(floor, shoes.applyBoneTransform(v, point.fromBufferAttribute(verts, v)).y)
      if (!Number.isFinite(floor)) throw Error('Cannot measure shoe contact.')
      const air = count ? 0 : Math.max(0, Math.min(source[7].y, source[8].y) - 0.1) * scale
      hips.position.y += air - floor / heightScale
      hips.position.toArray(pos, 3 * f)
      for (const j of tracked) bones[j].quaternion.normalize().toArray(keys[j], 4 * f)
    }
  } finally {
    hips.position.copy(origin)
    bones.forEach((b, i) => b.quaternion.copy(original[i]))
    root.updateMatrixWorld(true)
  }
  pos.set(pos.subarray(3 * (frames - 1), 3 * frames), 3 * frames)
  const tracks: KeyframeTrack[] = [new VectorKeyframeTrack('Hips.position', times, pos)]
  for (const j of tracked) {
    keys[j].set(keys[j].subarray(4 * (frames - 1), 4 * frames), 4 * frames)
    tracks.push(new QuaternionKeyframeTrack(names[j] + '.quaternion', times, keys[j]))
  }
  for (const side of ['Left', 'Right']) {
    for (const [digit, finger] of ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'].entries()) {
      for (let part = 1; part <= 3; part++) {
        const bone = root.getObjectByName(side + 'Hand' + finger + part)
        if (!bone) continue
        const values = new Float32Array(times.length * 4)
        let bend = 0.12,
          spread = 0
        for (let i = 0; i < times.length; i++) {
          const { text, active } =
            parts[starts.slice(1).findIndex((end) => end > Math.min(frames - 1, i))]
          const point = active(side) && /\bpoint(?:s|ing)?\b/.test(text)
          const closed =
            active(side) && (/fist|punch|box|grip|grab/.test(text) || (point && digit !== 0))
          const open =
            active(side) && (/wave|waving|hello|palm|clap/.test(text) || (point && digit === 0))
          const thumb = finger === 'Thumb'
          const target = closed
            ? thumb
              ? 0.5
              : part === 2
                ? 1.15
                : 0.83
            : open
              ? thumb
                ? -0.23
                : -0.05
              : 0.1 + 0.037 * digit + 0.027 * Math.sin(times[i] * 3 + part)
          bend += (target - bend) * (part === 3 ? 0.36 : 0.46)
          const sign = side === 'Left' ? -1 : 1
          spread += ((part === 1 && open ? 0.054 * (digit - 1.35) : 0) - spread) * 0.46
          q.setFromAxisAngle(arm.set(0, 0, 1), sign * bend)
          if (thumb || spread)
            q.multiply(
              twist.setFromAxisAngle(arm.set(0, 1, 0), sign * (thumb ? bend * 0.8 : spread)),
            )
          q.premultiply(bone.quaternion).toArray(values, i * 4)
        }
        tracks.push(new QuaternionKeyframeTrack(bone.name + '.quaternion', times, values))
      }
    }
  }
  return acting(
    new AnimationClip('Performance', frames / 20, tracks),
    root,
    words.map((text, i) => direct(text, starts[i] / 20, starts[i + 1] / 20)),
  )
}
