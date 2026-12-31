import {
  AnimationClip,
  Bone,
  Mesh,
  NumberKeyframeTrack,
  QuaternionKeyframeTrack,
  VectorKeyframeTrack,
  type Object3D,
  type KeyframeTrack
} from 'three'
import type { Expression, Pose } from './motion'
import type { Recipe } from './types'
// Rest coordinates in metres. The elbows point backwards and the hind knees forwards.
// Limb proportions also drive the two-link ground contact solver.
export const legs = [
  {
    kind: 'Front',
    root: [0.72, 0.32],
    knee: [0.43, 0.21],
    ankle: [0.145, 0.355]
  },
  {
    kind: 'Rear',
    root: [0.72, -0.32],
    knee: [0.43, -0.178],
    ankle: [0.145, -0.395]
  }
] as const

const periods: Record<Pose, number> = {
  walk: 1.2,
  wave: 3,
  idle: 4,
  rest: 1,
  fly: 2
}
function driver(scene: Object3D) {
  const family = (scene.userData.avatarWorkshop as Recipe | undefined)?.family
  const stag = family === 'stag',
    cat = family === 'cat',
    dragon = family === 'dragon'
  // Keep a common period for the animation picker, but vary stride, hoof
  // clearance and the order of footfalls for each animal.
  const gait = stag
    ? { step: 0.161, lift: 0.158, lag: 0.91, bob: 0.014 }
    : cat
      ? { step: 0.132, lift: 0.084, lag: 0.61, bob: 0.005 }
      : dragon
        ? { step: 0.12, lift: 0.091, lag: 0.67, bob: 0.019 }
        : { step: 0.144, lift: 0.098, lag: 0.74, bob: 0.01 }
  const bones: Record<string, Bone> = {},
    faces: Mesh[] = []
  scene.traverse((node) => {
    if (node instanceof Bone) bones[node.name] = node
    if (node instanceof Mesh && node.morphTargetInfluences?.length) faces.push(node)
  })
  // Solve each elbow/knee in the sagittal plane. Paws counter-rotate through
  // stance, so the soles meet the floor even as the torso bobs.
  function plant(side: string, leg: (typeof legs)[number], rise: number, reach: number, bob: number, pitch: number) {
    const { root, knee, ankle, kind } = leg,
      limb = side + kind
    const a = knee[1] - root[1],
      b = root[0] - knee[0],
      c = ankle[1] - knee[1],
      d = knee[0] - ankle[0]
    const upper = Math.hypot(a, b),
      lower = Math.hypot(c, d)
    const dz = ankle[1] + reach - root[1],
      down = root[0] - ankle[0] - rise + bob
    const distance = Math.hypot(dz, down)
    const cosine = (distance * distance + upper * upper - lower * lower) / (2 * distance * upper)
    const bend = Math.acos(Math.max(-1, Math.min(1, cosine)))
    const theta = Math.atan2(dz, down) + (kind === 'Front' ? -bend : bend)
    const phi = Math.atan2(dz - upper * Math.sin(theta), down - upper * Math.cos(theta))
    const first = Math.atan2(a, b) - theta,
      second = Math.atan2(c, d) - phi
    bones[limb + 'Upper'].rotation.x = first
    bones[limb + 'Lower'].rotation.x = second - first
    bones[limb + 'Paw'].rotation.x = pitch - second
    bones[limb + 'Toes'].rotation.x = -pitch * 0.36
  }
  function pose(time: number, action: Pose, expression: Expression) {
    const t = (time * 2 * Math.PI) / periods[action]
    const rise = action === 'wave' ? Math.min(1, 1 - Math.cos(t)) : 0
    const wave = rise * rise * (3 - 2 * rise)
    const fly = action === 'fly' && !!bones.LeftWing
    const walk = action === 'walk',
      active = action !== 'rest' ? 1 : 0
    const flutter = dragon ? t : 2 * t,
      sway = Math.sin(t) * active
    const bob = walk ? -0.008 - gait.bob * Math.cos(2 * t) : 0.005 * sway
    bones.Hips.position.y = 0.72 + bob + (fly ? 0.31 - 0.072 * Math.sin(flutter - 0.3) : 0)
    const nod = stag ? 0.286 * wave : dragon ? 0.11 * wave : 0.082 * wave
    bones.Head.rotation.set(
      0.043 * sway + nod + (walk && dragon ? 0.056 * Math.sin(2 * t) : 0),
      (cat ? 0.208 : 0.128) * sway,
      (cat ? -0.281 : stag ? -0.082 : -0.165) * wave
    )
    bones.Neck.rotation.x = fly ? 0.058 * Math.cos(flutter) : -0.029 * wave
    bones.Tail.rotation.set(
      0.077 * sway + 0.182 * wave,
      0.33 * Math.sin(2 * t) * active + 0.29 * wave * Math.sin(4 * t),
      0
    )
    bones.TailMid.rotation.set(0.12 * Math.sin(t - 0.59) * active, 0.27 * Math.sin(2 * t - 0.48) * active, 0)
    bones.TailTip.rotation.set(0.12 * Math.sin(t - 1.12) * active, 0.25 * Math.sin(2 * t - 0.88) * active, 0)
    if (cat) {
      // The upright tabby tail sways about its local Z axis. Propagate a
      // smaller, faster flick to its hooked end.
      bones.Tail.rotation.set(0.062 * sway, 0, 0.247 * sway)
      bones.TailMid.rotation.set(0, 0.075 * sway, 0.299 * active * Math.sin(t - 0.77))
      bones.TailTip.rotation.set(
        0.127 * sway,
        0.217 * active * Math.sin(3 * t - 0.75),
        0.211 * active * Math.sin(2 * t - 1.4)
      )
    } else if (stag) {
      const flick = active * Math.max(0, Math.sin(t)) ** 8
      bones.Tail.rotation.set(0.42 * flick, 0.27 * flick, 0)
      bones.TailMid.rotation.set(0.11 * sway, 0.16 * flick, 0)
      bones.TailTip.rotation.set(0.09 * sway, 0.37 * flick, 0)
    } else if (dragon) {
      bones.Tail.rotation.set(0.093 * sway, 0.254 * sway, 0)
      bones.TailMid.rotation.set(0.08 * active * Math.sin(t - 0.69), 0.244 * active * Math.sin(t - 0.55), 0)
      bones.TailTip.rotation.set(0.144 * active * Math.sin(t - 1.08), 0.321 * active * Math.sin(t - 1.29), 0)
    }
    const wide = expression === 'surprise' ? 1 : 0,
      smile = expression === 'smile' ? 1 : 0
    for (const side of ['Left', 'Right']) {
      const sign = side === 'Left' ? 1 : -1
      bones[side + 'Ear'].rotation.set(
        0.08 * sway - 0.17 * wide,
        0.08 * active * Math.sin(3 * t + 0.61 * sign),
        -sign * (0.21 * wave + 0.105 * smile)
      )
      if (cat || stag) {
        const listen = Math.max(0, Math.sin(2 * t + sign * 1.17)) ** 10 * active
        bones[side + 'Ear'].rotation.y += sign * listen * (stag ? 0.435 : 0.328)
        bones[side + 'Ear'].rotation.z -= sign * listen * 0.13
      }
      bones[side + 'Eye'].rotation.y = -0.06 * sway
      const wing = bones[side + 'Wing']
      if (wing) {
        wing.rotation.set(
          0.054 * sway,
          -sign * (fly ? 1.105 : 0.12 * wave),
          sign * (fly ? (dragon ? 0.354 : 0.5) * Math.sin(flutter) : 0.042 * sway + 0.091 * wave),
          'ZYX'
        )
        bones[side + 'WingElbow'].rotation.set(
          fly ? 0.21 * Math.sin(flutter - 0.35) : -0.043 * sway,
          fly ? -0.24 * sign : 0,
          0
        )
        bones[side + 'WingWrist'].rotation.set(
          fly ? 0.275 * Math.sin(flutter - 0.94) : -0.066 * sway,
          fly ? 0.19 * sign : 0,
          0
        )
      }
      for (const leg of legs) {
        const front = leg.kind === 'Front'
        // Offsetting the hind paws from the diagonal pair gives a four-beat walk.
        const phase = t + (sign < 0 ? Math.PI : 0) + (front ? 0 : Math.PI * gait.lag)
        const air = walk ? Math.max(0, -Math.sin(phase)) : 0
        const greet = sign < 0 && front ? wave : 0
        const height =
          gait.lift * air ** 2 +
          greet * (0.306 + (cat ? 0.086 : 0.054) * Math.sin((cat ? 5 : 4) * t)) +
          (fly ? (front ? 0.079 : 0.144) : 0)
        const stride = (walk ? gait.step * Math.cos(phase) : 0) + 0.291 * greet + (fly ? (front ? -0.088 : -0.28) : 0)
        const pitch = air ** 2 * 0.27 + greet * (-0.34 + 0.38 * Math.cos(4 * t)) + (fly ? 0.81 : 0)
        plant(side, leg, height, stride, bob, pitch)
      }
    }
    const blink =
      expression === 'blink'
        ? 1
        : active * Math.max(0, 1 - 12 * Math.abs((time % periods[action]) - 0.67 * periods[action]))
    const weights: Record<string, number> = {
      jawOpen: expression === 'talk' ? 0.12 + 0.54 * Math.sin(5 * t) ** 2 : 0.62 * wide + 0.28 * smile,
      mouthPucker: expression === 'talk' ? 0.4 * Math.sin(3 * t) ** 4 : 0,
      eyeBlinkLeft: blink,
      eyeBlinkRight: blink,
      eyeWideLeft: wide,
      eyeWideRight: wide,
      browInnerUp: wide + 0.56 * smile,
      mouthSmileLeft: smile,
      mouthSmileRight: smile
    }
    for (const face of faces) {
      const d = face.morphTargetDictionary!,
        w = face.morphTargetInfluences!
      w.fill(0)
      for (const [key, value] of Object.entries(weights)) if (d[key] !== undefined) w[d[key]] = value
    }
    scene.updateMatrixWorld(true)
  }
  return { bones: Object.values(bones), faces, pose }
}

const cast = new WeakMap<Object3D, ReturnType<typeof driver>>()
function actor(scene: Object3D) {
  let rig = cast.get(scene)
  if (!rig) {
    rig = driver(scene)
    cast.set(scene, rig)
  }
  return rig
}
export function poseCreature(scene: Object3D, seconds: number, pose: Pose, expression: Expression) {
  actor(scene).pose(seconds, pose, expression)
}
export function creatureClips(scene: Object3D): AnimationClip[] {
  const { bones, faces, pose } = actor(scene)
  const clips: [string, Pose, Expression][] = [
    ['Idle', 'idle', 'neutral'],
    ['Walk', 'walk', 'neutral'],
    ['Wave', 'wave', 'smile'],
    ['Talk', 'idle', 'talk']
  ]
  if (scene.getObjectByName('LeftWing')) clips.push(['Fly', 'fly', 'neutral'])
  try {
    return clips.map(([name, action, expression]) => {
      const duration = periods[action],
        times = Float32Array.from({ length: duration * 30 + 1 }, (_, i) => i / 30)
      const tracks: KeyframeTrack[] = []
      const turns = bones.map(() => new Float32Array(times.length * 4))
      const shapes = faces.map((m) => new Float32Array(times.length * m.morphTargetInfluences!.length))
      const path = new Float32Array(times.length * 3)
      const root = scene.getObjectByName('Hips')!
      times.forEach((t, i) => {
        pose(t, action, expression)
        bones.forEach((b, j) => b.quaternion.toArray(turns[j], i * 4))
        faces.forEach((m, j) => shapes[j].set(m.morphTargetInfluences!, i * m.morphTargetInfluences!.length))
        root.position.toArray(path, 3 * i)
      })
      bones.forEach((b, i) => {
        if (turns[i].some((v, k) => k % 4 !== 3 && Math.abs(v) > 1e-6))
          tracks.push(new QuaternionKeyframeTrack(b.name + '.quaternion', times, turns[i]))
      })
      faces.forEach((m, i) => tracks.push(new NumberKeyframeTrack(m.name + '.morphTargetInfluences', times, shapes[i])))
      tracks.push(new VectorKeyframeTrack('Hips.position', times, path))
      return new AnimationClip(name, duration, tracks)
    })
  } finally {
    pose(0, 'rest', 'neutral')
  }
}
