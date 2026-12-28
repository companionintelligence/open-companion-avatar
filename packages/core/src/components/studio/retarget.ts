import {
  AnimationClip,
  MathUtils,
  Matrix4,
  SkinnedMesh,
  Object3D,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack
} from 'three'
import { acting } from '@ci-avatar/creator/acting'
import { handcraftTracks } from './handcraft'
import { fingerTracks, type FingerTimeline } from './motionFingers'
import { clap, armStrike, gestureArm } from './motionHands'
import { runningArms, runningStep } from './motionRun'
import { stepAt } from './motionSteps'
import { strikeAt } from './motionStrike'
import { legAt, lockFootsteps, solveLeg } from './motionFeet'
import { fitStance, stanceTarget } from './motionVertical'
import { steer, yaw } from './trajectory'
import type { Performance } from './motionInference'

// SprongMotion uses the HumanML3D order, +Y up, +Z forward. The arm and neck rest axes
// differ substantially from the avatar's. Transfer the directions of the limbs in world
// space, keeping the avatar's own joint lengths and axes. Only the hips translate.
const joints = [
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
  'RightHand'
]
const aim = new Map([
  [1, 4],
  [2, 5],
  [4, 7],
  [5, 8],
  [13, 16],
  [14, 17],
  [16, 18],
  [17, 19],
  [18, 20],
  [19, 21]
])
const axes = [0, 3, 6, 9, 1, 2, 4, 5, 7, 8, 12, 13, 14, 16, 17, 18, 19]

export function retarget(motion: Performance, root: Object3D, inPlace = false): AnimationClip {
  const bones = joints.map((name) => {
    const bone = root.getObjectByName(name)
    if (!bone) throw new Error('Missing joint ' + name)
    return bone
  })
  const moving =
    motion.waves.some((hand) => hand !== 'none') ||
    motion.goals.some((goal) => goal.claps || goal.arms || (goal.strike && goal.strike.action !== 'kick'))
      ? [...axes, 20, 21]
      : axes
  const rest = bones.map((bone) => bone.quaternion.clone())
  const hip = bones[0].position.clone()
  const scale = hip.y / 0.94
  const times = Float32Array.from({ length: motion.frames }, (_, i) => i / motion.fps)
  const positions = new Float32Array(motion.frames * 3)
  const rotations = joints.map(() => new Float32Array(motion.frames * 4))
  const source = joints.map(() => new Vector3())
  const dir = new Vector3(),
    local = new Vector3(),
    q = new Quaternion(),
    delta = new Quaternion()
  const world = new Quaternion()
  // The local coordinates here are metres under Armature, even for a taller or shorter avatar.
  const armature = bones[0].parent!
  const parentRotation = armature.getWorldQuaternion(new Quaternion())
  const height = (i: number) => armature.worldToLocal(bones[i].getWorldPosition(local)).y
  const soles = [7, 8, 10, 11].map((i) => height(i))
  const shoes = root.getObjectByName('Wolf3D_Outfit_Footwear')
  const footwear = shoes ?? root.getObjectByName('Wolf3D_Body')
  const toRig = new Matrix4()
  // A scan keeps feet in the body skin. Select their bind-pose vertices
  // once, so the same surface test covers both shoes and scanned soles
  // without sampling the full body at every keyframe.
  const feet: number[] = []
  if (!shoes && footwear instanceof SkinnedMesh) {
    root.updateWorldMatrix(true, true)
    toRig.copy(armature.matrixWorld).invert().multiply(footwear.matrixWorld)
    const ankle = Math.max(soles[0], soles[1])
    for (let i = 0; i < footwear.geometry.attributes.position.count; i++) {
      if (footwear.getVertexPosition(i, local).applyMatrix4(toRig).y <= ankle + 0.035) feet.push(i)
    }
  }
  const ground = () => {
    if (!(footwear instanceof SkinnedMesh) || (!shoes && !feet.length))
      return Math.min(...[7, 8, 10, 11].map((i, n) => height(i) - soles[n]))
    // On a rolled foot the heel or tip extends beyond the ankle and toe
    // joints. Measure the skinned surface in rig metres before scaling stature.
    armature.updateWorldMatrix(true, true)
    toRig.copy(armature.matrixWorld).invert().multiply(footwear.matrixWorld)
    let lowest = Infinity
    const count = shoes ? footwear.geometry.attributes.position.count : feet.length
    for (let j = 0; j < count; j++)
      lowest = Math.min(lowest, footwear.getVertexPosition(shoes ? j : feet[j], local).applyMatrix4(toRig).y)
    return lowest
  }
  const up = new Vector3(0, 1, 0),
    across = new Vector3(0, 0, 1)
  const heading = new Quaternion(),
    target = new Quaternion(),
    palm = new Quaternion()
  const forward = new Vector3()
  const stance = motion.goals.some(stanceTarget)
  const clearance = new Float32Array(motion.frames)
  const hands: FingerTimeline = [[], []]
  const restore = () => {
    bones[0].position.copy(hip)
    bones.forEach((bone, i) => bone.quaternion.copy(rest[i]))
    root.updateMatrixWorld(true)
  }
  let block = 0
  try {
    for (let frame = 0; frame < motion.frames; frame++) {
      for (let i = 0; i < 22; i++) source[i].fromArray(motion.joints, (frame * 22 + i) * 3)
      const hips = bones[0].position.copy(hip)
      hips.x += (source[0].x - motion.joints[0]) * scale
      hips.z += (source[0].z - motion.joints[2]) * scale
      hips.y += (source[0].y - 0.94) * scale
      if (frame >= motion.starts[block + 1]) block++
      const wave = motion.goals[block].arms ? 'none' : motion.waves[block]
      const elapsed = (frame - motion.starts[block]) / motion.fps
      const remaining = (motion.starts[block + 1] - 1 - frame) / motion.fps
      const goal = motion.goals[block]
      const duration = elapsed + remaining
      const lead = goal.waves || goal.claps ? Math.min(0.28, duration * 0.2) : 0.4
      const strength = MathUtils.smoothstep(Math.min(elapsed, remaining), 0, lead)
      const cycle = MathUtils.clamp((elapsed - lead) / (duration - 2 * lead), 0, 1)
      const phase = goal.waves ? 2 * Math.PI * goal.waves * cycle : elapsed * 9
      // The avatar faces +Z at rest, with the index knuckle on the thumb
      // side of local +Y. Turn the palm with the shoulders, including on turns.
      dir.subVectors(source[16], source[17])
      heading.setFromAxisAngle(up, Math.atan2(-dir.z, dir.x))
      forward.set(0, 0, 1).applyQuaternion(heading)
      const step = goal.steps
        ? stepAt(goal, frame - motion.starts[block], motion.starts[block + 1] - motion.starts[block])
        : undefined
      const relax = motion.goals[block].relaxed
        ? Math.min(
            block > 0 && !motion.goals[block - 1].relaxed ? MathUtils.smoothstep(elapsed, 0, 0.32) : 1,
            block + 1 < motion.goals.length && !motion.goals[block + 1].relaxed
              ? MathUtils.smoothstep(remaining, 0, 0.32)
              : 1
          )
        : 0
      for (const i of moving) {
        const bone = bones[i]
        const child = aim.get(i)
        const side = i % 2 === 0 ? 1 : -1
        const gesture = i >= 16 && (wave === 'both' || wave === (side === 1 ? 'left' : 'right')) ? strength : 0
        if (child !== undefined) {
          dir.subVectors(source[child], source[i]).normalize()
          if (relax && i >= 16) {
            // Match the arm swing to the opposite stride, even when the
            // generator holds its arms out for balance. Leave authored
            // gestures alone and blend out along their approach.
            const leg = i % 2
            const stride = local.subVectors(source[7 + leg], source[0]).dot(forward)
            const swing = step
              ? step.moving === leg
                ? step.arm
                : -step.arm
              : MathUtils.clamp(-stride * 1.2, -0.43, 0.43)
            const upper = i < 18
            local
              .set(side * (upper ? 0.14 : 0.025), -1, swing + (upper ? -0.13 : 0.18))
              .normalize()
              .applyQuaternion(heading)
            const amount = step ? 0.89 : 0.36 + 0.56 * MathUtils.smoothstep(1 - dir.dot(local), 0.035, 0.78)
            dir.lerp(local, relax * amount).normalize()
          }
          if (i >= 16 && !goal.arms && (goal.raise === 'both' || goal.raise === (side === 1 ? 'left' : 'right'))) {
            // Raise from the shoulder, keeping a slight bend at the elbow.
            local
              .set(side * (i < 18 ? 0.22 : 0.04), 1, i < 18 ? 0.12 : 0.025)
              .normalize()
              .applyQuaternion(heading)
            delta.setFromUnitVectors(dir, local)
            dir.applyQuaternion(q.identity().slerp(delta, strength * 0.92))
          }
          if (gesture && i < 18) {
            // Keep the model's upper-arm trajectory, softly drawing an extended
            // elbow back under the hand so that a greeting reads at a distance.
            local
              .set(side * 0.74, -0.12, 0.65)
              .normalize()
              .applyQuaternion(heading)
            dir.lerp(local, gesture * 0.54).normalize()
          }
          dir.applyQuaternion(parentRotation)
          bone.parent!.getWorldQuaternion(world)
          dir.applyQuaternion(world.invert())
          local.copy(bones[child].position).normalize().applyQuaternion(rest[i])
          delta.setFromUnitVectors(local, dir)
          if (i === 13 || i === 14) delta.slerp(new Quaternion(), 0.65)
          bone.quaternion.copy(delta).multiply(rest[i])
          if (gesture && i >= 18) {
            // A raised wrist alone is ambiguous between reaching and waving.
            // Orient the forearm and palm together, leaving a small wrist arc.
            const swing = side * Math.sin(phase)
            palm
              .copy(parentRotation)
              .multiply(heading)
              .multiply(q.setFromAxisAngle(across, 0.27 * swing))
            target
              .copy(world)
              .multiply(palm)
              .multiply(q.copy(rest[i + 2]).invert())
            bone.quaternion.slerp(target, gesture)
          }
        } else if (i === 20 || i === 21) {
          bone.quaternion.copy(rest[i])
          if (gesture)
            bone.quaternion.premultiply(q.setFromAxisAngle(across, gesture * side * 0.19 * Math.sin(phase - 0.3)))
        } else if (i === 12 && motion.source !== 'Video') {
          // A head landmark lies in front of the neck on the source skeleton.
          const gaze = dir.subVectors(source[15], source[12]).normalize()
          const pitch = Math.max(-0.65, Math.min(0.65, 1.1 - Math.asin(Math.min(1, gaze.y))))
          bone.quaternion.copy(rest[i]).multiply(q.setFromAxisAngle(local.set(1, 0, 0), pitch * (1 - 0.62 * relax)))
        } else if (i === 7 || i === 8) {
          // Orient the complete foot in the direction of the toes, preserving its resting arch.
          dir.subVectors(source[i + 3], source[i]).normalize()
          const lift = Math.asin(Math.max(-1, Math.min(1, dir.y))) + 0.42
          q.setFromAxisAngle(local.set(0, 1, 0), Math.atan2(dir.x, dir.z))
          q.multiply(delta.setFromAxisAngle(local.set(1, 0, 0), -lift))
          bone.parent!.getWorldQuaternion(world)
          const base = rest[0]
            .clone()
            .multiply(rest[i - 6])
            .multiply(rest[i - 3])
            .multiply(rest[i])
          bone.quaternion.copy(world.invert()).multiply(parentRotation).multiply(q).multiply(base)
        } else {
          q.fromArray(motion.rotations, (frame * 22 + i) * 4).normalize()
          // A plain step can inherit a deep bow from an otherwise accurate
          // candidate. Limit excess spinal tilt, keeping the model's twist
          // and small weight shifts. Explicit gestures retain the raw pose.
          if (relax && (i === 3 || i === 6 || i === 9)) {
            const twist = delta.set(0, q.y, 0, q.w).normalize()
            const tilt = q.angleTo(twist)
            if (tilt > 0.085) q.slerp(twist, relax * (1 - 0.085 / tilt))
          }
          bone.quaternion.copy(q).multiply(rest[i])
        }
      }
      if (goal.claps && strength) {
        // Align the closest approach with a real keyframe, including
        // when the action duration is not divisible by the clap count.
        const period = (duration - 2 * lead) / goal.claps
        const peak = lead + (Math.min(goal.claps - 1, Math.floor(cycle * goal.claps)) + 0.5) * period
        const offset = Math.min(0.5, Math.abs(elapsed - Math.round(peak * motion.fps) / motion.fps) / period)
        clap(
          bones,
          world.copy(parentRotation).multiply(heading),
          0.5 - 0.5 * Math.cos(2 * Math.PI * offset),
          strength,
          goal.overhead
        )
      }
      for (const i of moving) bones[i].quaternion.normalize().toArray(rotations[i], frame * 4)
      const lift = Math.max(0, Math.min(source[10].y, source[11].y, source[7].y - 0.055, source[8].y - 0.055))
      // The source toes are slightly above the floor. Preserve actual jumps.
      clearance[frame] =
        (goal.strike || goal.arms) && goal.metres === 0 && goal.bearing === 0 ? 0 : Math.max(0, lift - 0.025) * scale
      hips.toArray(positions, frame * 3)
    }
    restore()
    const worldScale = armature.getWorldScale(local).x
    if (motion.goals.some((g) => g.turn !== undefined || g.metres !== undefined))
      steer(motion, positions, rotations[0], worldScale)
    // Lock the final sequence, including the transitions between measured
    // poses and generated steps. The same take may be reused on another rig.
    const bindFloor = motion.goals.some((goal) => goal.vertical?.action === 'squat') ? ground() : 0
    const contacts = stance ? fitStance(motion, bones, positions, rotations, worldScale, clearance) : motion.contacts
    lockFootsteps({ ...motion, contacts }, bones, positions, rotations)
    block = 0
    // Measure the final pose after IK. Scanned heels can share weights
    // with the shin, so even a fixed ankle can move the lowest vertex.
    for (let frame = 0; frame < motion.frames; frame++) {
      bones[0].position.fromArray(positions, 3 * frame)
      for (const i of moving) bones[i].quaternion.fromArray(rotations[i], 4 * frame)
      if (frame >= motion.starts[block + 1]) block++
      const goal = motion.goals[block]
      const { arms, strike } = goal
      const running = goal.steps?.gait && !goal.claps
      if (running || arms || (strike && strike.action !== 'kick')) {
        const start = motion.starts[block],
          frames = motion.starts[block + 1] - start
        const hips = bones[0].quaternion
        heading.setFromAxisAngle(up, yaw(hips.x, hips.y, hips.z, hips.w)).premultiply(parentRotation)
        if (running) runningArms(bones, rest, heading, runningStep(goal, frame - start, frames))
        if (arms) {
          for (const cue of arms) {
            const pose = gestureArm(bones, rest, heading, cue, frame - start, frames, motion.fps)
            if (pose) hands[cue.side === 'left' ? 0 : 1][frame] = pose
          }
        } else if (strike) {
          const beat = strikeAt(strike, frame - start, frames, motion.fps)
          armStrike(bones, heading, strike.action === 'punch', beat)
          if (strike.action === 'punch') hands[0][frame] = hands[1][frame] = { shape: 'fist', amount: beat.blend }
        }
        for (const i of [16, 17, 18, 19, 20, 21]) bones[i].quaternion.normalize().toArray(rotations[i], 4 * frame)
      }
      let floor = ground()
      if (motion.goals[block].vertical?.action === 'squat') {
        // A scanned heel may share weights with the shin. Raising the
        // pelvis alone to clear the sole shortens a prescribed squat.
        // Compensate with a small knee bend, keeping the ankle over its
        // original horizontal target, then sample the skinned sole again.
        const bend = hip.y - bones[0].position.y
        const limit = Math.min(0.025 / worldScale, Math.max(0, bend * 0.25))
        const correction = MathUtils.clamp(bindFloor - floor, -limit, limit)
        if (Math.abs(correction) * worldScale > 0.001) {
          for (const side of [0, 1]) {
            const leg = legAt(bones, rotations, bones[0].position, frame, side)
            solveLeg(leg, correction, rotations, frame, side)
            for (const i of [1 + side, 4 + side, 7 + side]) bones[i].quaternion.fromArray(rotations[i], 4 * frame)
          }
          floor = ground()
        }
      }
      positions[3 * frame + 1] += clearance[frame] - floor
    }
  } finally {
    restore()
  }
  // Center only the last step so every pose matches the travelling export.
  if (inPlace)
    for (let f = 0; f < motion.frames; f++) {
      positions[f * 3] = hip.x
      positions[f * 3 + 2] = hip.z
    }
  // glTF derives duration from the last key. Preserve the final 50 ms
  // hold so a reloaded clip doesn't loop before its last planted frame.
  const duration = motion.frames / motion.fps
  const positionTimes = new Float32Array([...times, duration])
  const heldPositions = new Float32Array([...positions, ...positions.subarray(-3)])
  // The body owns the wrist. Only replace the selected hand's finger rotations.
  const fingers = new Map(fingerTracks(bones, times, hands).map((track) => [track.name, track]))
  for (const side of ['Left', 'Right'] as const) {
    const clip = motion.fingers?.[side]
    if (!clip) continue
    if (clip.side !== side) throw new Error('Finger layer handedness mismatch.')
    for (const track of handcraftTracks(clip, bones[side === 'Left' ? 20 : 21], duration)) {
      fingers.set(track.name, track)
    }
  }
  const result = new AnimationClip(motion.source ? motion.source + ' motion' : 'Generated motion', duration, [
    new VectorKeyframeTrack('Hips.position', positionTimes, heldPositions),
    ...moving.map((i) => new QuaternionKeyframeTrack(joints[i] + '.quaternion', times, rotations[i])),
    ...fingers.values()
  ])
  return motion.acting && !motion.source ? acting(result, root, motion.acting) : result
}
