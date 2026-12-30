import { AnimationMixer, Euler, Group, MathUtils, Quaternion, Vector3 } from 'three'
import type { AnimationClip, Object3D } from 'three'

export type AnimalAction = 'idle' | 'sleep' | 'act-cute' | 'walk' | 'run'

export interface AnimalFrame {
  /** Signed metres per second along the animal's forward axis. */
  speed: number
  /** Mouth opening from the current voice or viseme envelope, in [0, 1]. */
  speaking: number
  /** Visitor's horizontal direction, radians from the cat's forward axis. */
  look?: number
  /** An explicit gait with zero travel previews that gait in place. */
  action: AnimalAction
}

// Bind-space metres from this +Z-forward rig. Keep the torso at the navigation
// point rather than centring on the tail. The curled sleep pose lies on one side.
// Nominal gait speeds come from planted paw travel per cycle at presentation size.
const maineCoon = {
  scale: 0.8,
  jaw: 'jaw_01',
  // The authored nap points the muzzle backwards. Turn on the spot,
  // fold the forepaws under the chin and keep the plume beside the body.
  sleepYaw: 83,
  sleepFloor: 0.068,
  sleepPose: {
    head: [0, -22, 0],
    chest: [0, 0, -6],
    frontUprR: [-8, 0, -6],
    frontLwrR: [-75, 0, 0],
    frontUprL: [0, 0, 8],
    frontLwrL: [-58, 0, 0],
    tail1: [0, 11, 0]
  },
  trickPose: { tail1: [31, 0, 0] },
  toes: ['frontToeL', 'frontToeR', 'rearToeL', 'rearToeR'],
  poses: {
    idle: { x: -0.036, z: 0.156, pace: 0 },
    'act-cute': { x: -0.036, z: 0.156, pace: 0 },
    sleep: { x: -0.095, z: 0.167, pace: 0 },
    walk: { x: 0, z: 0.214, pace: 0.72 },
    run: { x: 0, z: 0.22, pace: 2.4 }
  }
}

// Keep edits on private clips. GLTFLoader shares its cache between instances.
function prepare(clip: AnimationClip, profile: typeof maineCoon) {
  const pose = clip.name === 'sleep' ? profile.sleepPose : clip.name === 'act-cute' ? profile.trickPose : null
  if (pose) {
    // Offset the native keys once. The normal mixer can then ease these
    // offsets in and out, including when a visitor interrupts the nap.
    const corrected = clip.clone()
    const key = new Quaternion()
    for (const [bone, angles] of Object.entries(pose)) {
      const track = corrected.tracks.find(t => t.name === bone + '.quaternion')
      if (!track) continue
      const offset = new Quaternion().setFromEuler(new Euler(...angles.map(MathUtils.degToRad)))
      for (let i = 0; i < track.values.length; i += 4) {
        key.fromArray(track.values, i).multiply(offset).toArray(track.values, i)
      }
    }
    return corrected
  }
  if (clip.name !== 'run') return clip
  // Close the nine-frame gallop at the first contact.
  const loop = clip.clone()
  for (const track of loop.tracks) {
    const size = track.getValueSize()
    if (track.times[track.times.length - 1] === clip.duration) {
      track.values.copyWithin(track.values.length - size, 0, size)
    }
  }
  return loop
}

/** Mount one skeleton clone. The caller owns the clone, its textures and its geometry. */
export function createAnimalRig(scene: Group, clips: readonly AnimationClip[], profile = maineCoon) {
  const object = new Group()
  const body = new Group()
  body.scale.setScalar(profile.scale)
  body.add(scene)
  object.add(body)
  const mixer = new AnimationMixer(scene)
  const layers = (Object.keys(profile.poses) as AnimalAction[]).flatMap(name => {
    const clip = clips.find(c => c.name === name)
    if (!clip) return []
    const action = mixer.clipAction(prepare(clip, profile))
    return [{ name, action, ...profile.poses[name], weight: 0, from: 0 }]
  })
  const idle = layers.find(layer => layer.name === 'idle') ?? layers[0]
  const head = scene.getObjectByName('head')
  const authoredHead = head?.quaternion.clone()
  const vertical = new Vector3()
  const turn = new Quaternion()
  let yaw = 0
  const jaw = scene.getObjectByName(profile.jaw)
  const unposedJaw = jaw?.quaternion.clone()
  const toes = profile.toes.map(name => scene.getObjectByName(name)).filter((n): n is Object3D => !!n)
  const centre = new Vector3()
  const axis = new Vector3()

  // Project a small capsule under each toe in the rig's local space. No skin
  // scans or world transforms, even on a scaled or tilted XR placement.
  function floor(runWeight: number, sleepWeight = 0) {
    let sole = Infinity
    for (const toe of toes) {
      centre.set(0, 0, 0)
      axis.set(0, 0, 1)
      for (let joint: Object3D | null = toe; joint && joint !== body; joint = joint.parent) {
        centre.multiply(joint.scale).applyQuaternion(joint.quaternion).add(joint.position)
        axis.applyQuaternion(joint.quaternion)
      }
      sole = Math.min(sole, centre.y - 0.019 - 0.023 * Math.abs(axis.y))
    }
    // A running animal should leave the ground on suspension frames.
    if (!Number.isFinite(sole)) return 0
    // Only transfer weight from the paws to the flank once the animal
    // finishes rolling. Starting sooner pushes its legs through the floor.
    const curled = MathUtils.smoothstep(sleepWeight, 0.82, 1)
    return MathUtils.lerp(sole > 0 ? sole * (1 - runWeight) : sole, profile.sleepFloor, curled)
  }

  let current = idle
  let elapsed = 0
  let fade = 0
  let mouth = 0
  function start() {
    if (!idle) return
    current = idle
    fade = 0
    idle.weight = idle.from = 1
    idle.action.reset().setEffectiveWeight(1).play()
    mixer.update(0)
    body.rotation.y = 0
    body.position.set(-idle.x, -floor(0), -idle.z).multiplyScalar(profile.scale)
    if (jaw) unposedJaw?.copy(jaw.quaternion)
    if (head) authoredHead?.copy(head.quaternion)
  }
  start()

  function update(dt: number, { speed, action, speaking, look = 0 }: AnimalFrame) {
    if (!idle) return
    // A StrictMode remount can reuse the same clone after cleanup. Reacquire
    // cached bindings instead of replaying actions detached by uncacheRoot.
    if (!current.action.isScheduled()) {
      for (const layer of layers) layer.action = mixer.clipAction(layer.action.getClip())
      start()
    }
    const delta = Number.isFinite(dt) ? Math.max(0, dt) : 0
    const travel = Number.isFinite(speed) ? Math.abs(speed) : 0
    const gait = travel > (current.name === 'run' ? 1.14 : 1.24) ? 'run' : 'walk'
    const requested = travel > 0.04 ? gait : action
    const target = layers.find(layer => layer.name === requested) ?? idle

    // Carry the current blend into interrupted transitions, e.g. sleep → idle
    // → walk. Two independent mixer fades would pull in the bind pose.
    if (target !== current) {
      for (const layer of layers) layer.from = layer.weight
      fade = target.name === 'sleep' || current.name === 'sleep' ? 0.58 : 0.22
      if (!target.action.isScheduled()) target.action.reset().play()
      elapsed = 0
      current = target
    }
    // Under reduced motion the last frame of a trick may be followed by
    // stationary zero-delta frames. Finish the return instead of freezing it.
    if (!delta && current === idle) {
      fade = 0
      mouth = 0
    }
    elapsed += delta
    const blend = fade ? MathUtils.smoothstep(elapsed, 0, fade) : 1
    let x = 0
    let z = 0
    let running = 0
    let sleeping = 0
    for (const layer of layers) {
      layer.weight = MathUtils.lerp(layer.from, layer === current ? 1 : 0, blend)
      if (!layer.weight && layer !== current) {
        if (layer.action.isScheduled()) layer.action.stop()
        continue
      }
      layer.action.setEffectiveWeight(layer.weight)
      if (layer.pace && travel > 0.04) {
        layer.action.timeScale = Math.sign(speed) * MathUtils.clamp(travel / layer.pace, 0.42, 1.7)
      } else if (layer === current) {
        layer.action.timeScale = 1
      }
      x += layer.x * layer.weight
      z += layer.z * layer.weight
      if (layer.name === 'run') running = layer.weight
      if (layer.name === 'sleep') sleeping = layer.weight
    }

    // Restore the mixer's exact output before applying another speech frame.
    // Three may skip writing unchanged quaternion keys.
    if (jaw && unposedJaw) jaw.quaternion.copy(unposedJaw)
    if (head && authoredHead) head.quaternion.copy(authoredHead)
    mixer.update(delta)
    if (head && authoredHead) {
      // The eyes are painted. Let the neck attend to a nearby visitor without
      // disturbing a stride, pulling a rear-facing head or changing the paws.
      authoredHead.copy(head.quaternion)
      const aim = Math.abs(look) < 1.45 ? MathUtils.clamp(look * 0.68, -0.36, 0.36) : 0
      yaw = delta ? MathUtils.damp(yaw, aim * idle.weight, 6, delta) : 0
      if (Math.abs(yaw) > 1e-5) {
        turn.identity()
        for (let parent = head.parent; parent && parent !== body; parent = parent.parent)
          turn.premultiply(parent.quaternion)
        vertical.set(0, 1, 0).applyQuaternion(turn.invert())
        head.quaternion.premultiply(turn.setFromAxisAngle(vertical, yaw))
      }
    }
    body.rotation.y = MathUtils.degToRad(profile.sleepYaw) * sleeping
    body.position.set(-x, -floor(running, sleeping), -z).multiplyScalar(profile.scale).applyQuaternion(body.quaternion)
    if (jaw && unposedJaw) {
      unposedJaw.copy(jaw.quaternion)
      const open = Number.isFinite(speaking) ? MathUtils.clamp(speaking, 0, 1) * (1 - sleeping) : 0
      mouth = MathUtils.damp(mouth, open, open > mouth ? 32 : 19, delta)
      jaw.rotateX(0.14 * mouth)
    }
  }

  function dispose() {
    if (jaw && unposedJaw) jaw.quaternion.copy(unposedJaw)
    yaw = 0
    if (head && authoredHead) head.quaternion.copy(authoredHead)
    mixer.stopAllAction()
    mixer.uncacheRoot(scene)
    for (const layer of layers) layer.weight = layer.from = 0
    if (jaw) unposedJaw?.copy(jaw.quaternion)
    if (head) authoredHead?.copy(head.quaternion)
    mouth = 0
  }

  return { object, update, dispose }
}
