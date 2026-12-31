import {
  AnimationClip,
  Bone,
  Euler,
  Mesh,
  NumberKeyframeTrack,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
  type Object3D,
  type KeyframeTrack,
} from 'three'

import { creatureClips, poseCreature } from './creature'
import { isCreature } from './types'
import { portraitMotion } from './realMotion'
import { poseChair } from './chairPose'
import { updateHair } from './hair'
import { updateCloth } from './clothMotion'
export { updateHair, updateCloth }
export { bakeHairMotion } from './hairExport'

export type Pose = 'idle' | 'wave' | 'walk' | 'rest' | 'fly'
export type Expression = 'neutral' | 'smile' | 'blink' | 'surprise' | 'talk'
const phases = { idle: 4, wave: 3, walk: 1.2, rest: 4, fly: 2 }

function actor(scene: Object3D) {
  const channels = new Map<
    string,
    { bone: Bone; local: Quaternion; basis: Quaternion; inverse: Quaternion }
  >()
  const faces: Mesh[] = []
  // Express gestures in bind-pose axes. Each joint retains its own
  // local basis, even when the forearm is not axis-aligned.
  scene.traverse((o) => {
    if (o instanceof Bone) {
      const basis =
        o.parent instanceof Bone
          ? channels.get(o.parent.name)!.basis.clone().multiply(o.parent.quaternion)
          : new Quaternion()
      channels.set(o.name, {
        bone: o,
        local: o.quaternion.clone(),
        basis,
        inverse: basis.clone().invert(),
      })
    }
    if (o instanceof Mesh && o.morphTargetInfluences?.length) faces.push(o)
  })
  const hips = channels.get('Hips')!.bone
  const origin = hips.position.clone()
  const human = scene.userData.avatarWorkshop?.portrait
    ? portraitMotion(scene, channels)
    : undefined
  const angle = new Euler(),
    delta = new Quaternion()
  function turn(name: string, x: number, y: number, z: number) {
    const joint = channels.get(name)
    if (!joint) return
    delta.setFromEuler(angle.set(x, y, z, 'XYZ'))
    joint.bone.quaternion
      .copy(joint.inverse)
      .multiply(delta)
      .multiply(joint.basis)
      .multiply(joint.local)
  }
  function pose(
    time: number,
    action: Pose,
    expression: Expression,
    simulationTime = time,
    individual = false,
    wind = 0,
  ) {
    const t = (time / phases[action]) * Math.PI * 2
    const sin = Math.sin(t),
      cos = Math.cos(t)
    const walk = action === 'walk',
      wave = action === 'wave',
      rest = action === 'rest'
    const reach = wave ? Math.min(1, 1.45 * (1 - cos)) : 0
    const lift = reach * reach * (3 - 2 * reach)
    const swing = walk ? sin : 0
    hips.position.copy(origin)
    if (walk && !human) hips.position.add(new Vector3(0.022 * cos, -0.019 * sin * sin, 0))
    let cues: Record<string, number> | undefined
    if (rest) for (const { bone, local } of channels.values()) bone.quaternion.copy(local)
    else if (human) {
      cues = human(time / phases[action], action, expression)
      for (const [name, { bone, local }] of channels) {
        if (name.endsWith('Hand')) bone.quaternion.multiply(local)
        else if (/Hand\w+1$/.test(name)) bone.quaternion.premultiply(local)
      }
    } else {
      turn('Hips', 0, 0.1 * swing, walk ? -0.035 * cos : 0)
      turn('Spine2', 0.018 * sin, -0.18 * swing, 0.04 * lift)
      turn('Head', 0.038 * sin + 0.055 * lift, 0.105 * sin + 0.08 * swing, -0.085 * lift)
      for (const side of ['Left', 'Right']) {
        const sign = side === 'Left' ? 1 : -1
        const h = sign > 0 ? 0 : lift
        const leg = sign * swing
        const bend = walk ? 0.57 * Math.max(0, -sign * cos) ** 2 : 0
        turn(side + 'UpLeg', -0.39 * leg - bend * 0.5, 0, 0)
        turn(side + 'Leg', bend, 0, 0)
        turn(side + 'Foot', 0.37 * leg - bend * 0.5, 0, 0)
        turn(
          side + 'Arm',
          0.26 * leg,
          -sign * (0.01 + 0.11 * h),
          -sign * (1.29 - 0.023 * sin - 0.97 * h),
        )
        turn(
          side + 'ForeArm',
          0,
          -sign * (0.145 + 0.08 * sin + 0.2 * h),
          sign * (0.055 + h * (1.62 + 0.22 * Math.sin(4 * t))),
        )
        turn(side + 'Hand', -h * 1.29, 0, sign * h * 0.27 * Math.sin(4 * t))
        for (const finger of ['Index', 'Middle', 'Ring', 'Pinky']) {
          for (let j = 1; j <= 3; j++)
            turn(side + 'Hand' + finger + j, 0, 0, -sign * (1 - h) * 0.17)
        }
      }
    }
    const blink =
      expression === 'blink'
        ? 1
        : rest
          ? 0
          : Math.max(0, 1 - 12 * Math.abs(((t / (Math.PI * 2)) % 1) - 0.7) * phases[action])
    const smile = expression === 'smile' ? 0.93 : 0,
      wide = expression === 'surprise' ? 0.9 : 0
    const jaw =
      expression === 'talk'
        ? 0.17 + 0.5 * Math.sin(5 * t) ** 2 + 0.13 * Math.sin(8 * t)
        : 0.59 * wide
    const weights: Record<string, number> = {
      mouthSmileLeft: smile,
      mouthSmileRight: smile,
      cheekSquintLeft: smile * 0.35,
      cheekSquintRight: smile * 0.35,
      eyeBlinkLeft: blink,
      eyeBlinkRight: blink,
      browInnerUp: wide,
      eyeWideLeft: wide,
      eyeWideRight: wide,
      jawOpen: jaw,
      mouthPucker: expression === 'talk' ? 0.38 * Math.sin(2 * t) ** 4 : 0,
    }
    if (cues) Object.assign(weights, cues)
    for (const mesh of faces) {
      const dict = mesh.morphTargetDictionary!,
        values = mesh.morphTargetInfluences!
      values.fill(0)
      for (const [key, w] of Object.entries(weights))
        if (dict[key] !== undefined) values[dict[key]] = w
    }
    if (scene.userData.avatarWorkshop?.seated) poseChair(scene, time, action)
    updateHair(scene, simulationTime, rest, wind, individual)
    updateCloth(scene, simulationTime, rest)
    scene.updateMatrixWorld(true)
  }
  return { pose, channels, faces, hips }
}
const actors = new WeakMap<Object3D, ReturnType<typeof actor>>()
function driver(scene: Object3D) {
  let rig = actors.get(scene)
  if (!rig) {
    rig = actor(scene)
    actors.set(scene, rig)
  }
  return rig
}
export function poseAvatar(
  scene: Object3D,
  seconds: number,
  pose: Pose = 'idle',
  expression: Expression = 'neutral',
) {
  if (isCreature(scene.userData.avatarWorkshop?.family))
    return poseCreature(scene, seconds, pose, expression)
  driver(scene).pose(seconds, pose, expression, seconds, true)
}

export function animationClips(scene: Object3D, wind = 0) {
  if (isCreature(scene.userData.avatarWorkshop?.family)) return creatureClips(scene)
  const { channels, faces, hips, pose } = driver(scene)
  function sample(name: string, move: Pose, expression: Expression) {
    const duration = phases[move]
    const times = Float32Array.from({ length: duration * 30 + 1 }, (_, i) => i / 30)
    const rotations = Array.from(channels.values(), ({ bone, local }) => ({
      bone,
      local,
      values: new Float32Array(times.length * 4),
      changed: false,
    }))
    const positions = new Float32Array(times.length * 3)
    const morphs = faces.map(
      (m) => new Float32Array(times.length * m.morphTargetInfluences!.length),
    )
    // Warm up the spring chains before the loop boundary.
    pose(0, 'rest', 'neutral')
    if (
      scene.getObjectByName('Hairstyle') ||
      scene.getObjectByName('HairGuide0_0') ||
      scene.userData.avatarWorkshop?.clothMotion
    ) {
      for (let i = 0; i < times.length - 1; i++)
        pose(times[i], move, expression, times[i], false, wind)
    }
    times.forEach((t, i) => {
      pose(t, move, expression, duration + t, false, wind)
      for (const r of rotations) {
        r.bone.quaternion.toArray(r.values, i * 4)
        if (Math.abs(r.bone.quaternion.dot(r.local)) < 0.99999999) r.changed = true
      }
      hips.position.toArray(positions, i * 3)
      faces.forEach((m, j) =>
        morphs[j].set(m.morphTargetInfluences!, i * m.morphTargetInfluences!.length),
      )
    })
    const tracks: KeyframeTrack[] = rotations
      .filter((r) => r.changed)
      .map((r) => new QuaternionKeyframeTrack(r.bone.name + '.quaternion', times, r.values))
    tracks.push(new VectorKeyframeTrack('Hips.position', times, positions))
    for (const [i, m] of faces.entries())
      tracks.push(new NumberKeyframeTrack(m.name + '.morphTargetInfluences', times, morphs[i]))
    return new AnimationClip(name, duration, tracks)
  }
  try {
    return [
      sample('Idle', 'idle', 'neutral'),
      sample('Wave', 'wave', 'smile'),
      sample(scene.userData.avatarWorkshop?.seated ? 'Roll' : 'Walk', 'walk', 'neutral'),
      sample('Talk', 'idle', 'talk'),
    ]
  } finally {
    pose(0, 'rest', 'neutral')
  }
}
