import { AnimationMixer, Euler, Group, MathUtils, Quaternion, Vector3 } from 'three'
import type { AnimationClip, Object3D } from 'three'
import type { AnimalId } from './animalCatalog'

export type AnimalAction = 'idle' | 'sleep' | 'act-cute' | 'walk' | 'run' | 'wag-tail' | 'eat' | 'alert' | 'idle-chew'

export interface AnimalFrame {
  /** Signed metres per second along the animal's forward axis. */
  speed: number
  /** Mouth opening from the current voice or viseme envelope, in [0, 1]. */
  speaking: number
  /** Visitor's horizontal direction, radians from the animal's forward axis. */
  look?: number
  /** An explicit gait with zero travel previews that gait in place. */
  action: AnimalAction
}

// Bind-space metres from this +Z-forward rig. Keep the torso at the navigation
// point rather than centring on the tail. The curled sleep pose lies on one side.
// Nominal gait speeds come from planted paw travel per cycle at presentation size.
type Pose = { x: number; z: number; pace: number }
type Sole = [radius: number, length: number, offset: number]
interface Profile {
  scale: number
  gaze: string
  runFloor: number
  poses: Partial<Record<AnimalAction, Pose>>
  // Toe-local contact capsule in metres. Left/right feet are not mirrors.
  soles: readonly [Sole, Sole, Sole, Sole]
  supports?: [string, string, string, string]
}
const toeNames = ['frontToeL', 'frontToeR', 'rearToeL', 'rearToeR']
const catSole: Sole = [0.019, 0.023, 0]
const maineCoon = {
  gaze: 'head',
  runFloor: 0,
  soles: [catSole, catSole, catSole, catSole] as const,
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
  poses: {
    idle: { x: -0.036, z: 0.156, pace: 0 },
    'act-cute': { x: -0.036, z: 0.156, pace: 0 },
    sleep: { x: -0.095, z: 0.167, pace: 0 },
    walk: { x: 0, z: 0.214, pace: 0.72 },
    run: { x: 0, z: 0.22, pace: 2.4 }
  }
}

// Each asset has its own authored bind pose, joint map and stride length.
// The long-necked rigs skin much of the face to the joint above the head.
const dogStand = { x: 0.02, z: -0.005, pace: 0 }
const alpacaStand = { x: 0.012, z: -0.045, pace: 0 }
const profiles: Record<AnimalId, Profile> = {
  'maine-coon': maineCoon,
  'labrador-retriever': {
    scale: 1.05,
    gaze: 'neck1',
    runFloor: 0.016,
    supports: ['frontLwrL', 'frontLwrR', 'rearLwrL', 'rearLwrR'],
    soles: [
      [0.02, 0.029, -0.002],
      [0.013, 0.027, -0.002],
      [0.029, 0.022, -0.001],
      [0.033, 0.014, -0.006]
    ],
    poses: {
      idle: dogStand,
      'wag-tail': dogStand,
      eat: dogStand,
      walk: { x: 0.003, z: 0.061, pace: 0.89 },
      run: { x: 0.003, z: 0.068, pace: 4.25 }
    }
  },
  alpaca: {
    scale: 0.83,
    gaze: 'neck_09',
    runFloor: 0.067,
    supports: ['frontLwrL', 'frontLwrR', 'rearHorselinkL', 'rearHorselinkR'],
    soles: [
      [0.027, 0.031, -0.022],
      [0.035, 0.035, -0.013],
      [0.033, 0.03, 0.011],
      [0.033, 0.023, -0.002]
    ],
    poses: {
      idle: alpacaStand,
      alert: alpacaStand,
      'idle-chew': alpacaStand,
      walk: { x: 0, z: 0.006, pace: 1.73 },
      run: { x: 0.002, z: 0.052, pace: 7.6 }
    }
  }
}

// Keep edits on private clips. GLTFLoader shares its cache between instances.
function prepare(clip: AnimationClip, species: AnimalId) {
  const pose = clip.name === 'sleep' ? maineCoon.sleepPose : clip.name === 'act-cute' ? maineCoon.trickPose : null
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
  // The Labrador's last idle frame looks down, 8 cm away from the
  // first. Ease back through its final half second before repeating.
  if (species === 'labrador-retriever' && clip.name === 'idle') {
    const loop = clip.clone()
    const key = new Quaternion()
    const to = new Quaternion()
    for (const track of loop.tracks) {
      const size = track.getValueSize()
      for (let i = 1; i < track.times.length; i++) {
        const amount = MathUtils.smoothstep(track.times[i], loop.duration - 0.55, loop.duration)
        if (!amount) continue
        const j = i * size
        const v = track.values
        if (size === 4) key.fromArray(v, j).slerp(to.fromArray(v), amount).toArray(v, j)
        else for (let k = 0; k < size; k++) v[j + k] = MathUtils.lerp(v[j + k], v[k], amount)
      }
    }
    return loop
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
export function createAnimalRig(scene: Group, clips: readonly AnimationClip[], species: AnimalId = 'maine-coon') {
  const profile = profiles[species]
  const object = new Group()
  const body = new Group()
  body.scale.setScalar(profile.scale)
  body.add(scene)
  object.add(body)
  const mixer = new AnimationMixer(scene)
  const layers = (Object.keys(profile.poses) as AnimalAction[]).flatMap(name => {
    const clip = clips.find(c => c.name === name)
    if (!clip) return []
    const action = mixer.clipAction(prepare(clip, species))
    return [{ name, action, ...profile.poses[name]!, weight: 0, from: 0 }]
  })
  const idle = layers.find(layer => layer.name === 'idle') ?? layers[0]
  const head = scene.getObjectByName(profile.gaze)
  const authoredHead = head?.quaternion.clone()
  const vertical = new Vector3()
  const lateral = new Vector3()
  let nod = 0
  const turn = new Quaternion()
  let yaw = 0
  const jaw = species === 'maine-coon' ? scene.getObjectByName(maineCoon.jaw) : undefined
  const unposedJaw = jaw?.quaternion.clone()
  const toes = toeNames.flatMap((name, i) => {
    const toe = scene.getObjectByName(name)
    const support = profile.supports && scene.getObjectByName(profile.supports[i])
    return toe ? [{ toe, support, authored: support?.position.clone(), shape: profile.soles[i], height: 0 }] : []
  })
  const centre = new Vector3()
  const axis = new Vector3()

  // Project a small capsule under each toe in the rig's local space. No skin
  // scans or world transforms, even on a scaled or tilted XR placement.
  function floor(runWeight: number, sleepWeight = 0, standing = 1) {
    let sole = Infinity
    let sum = 0
    for (const foot of toes) {
      const {
        toe,
        shape: [radius, length, offset]
      } = foot
      centre.set(0, 0, 0)
      axis.set(0, 0, 1)
      for (let joint: Object3D | null = toe; joint && joint !== body; joint = joint.parent) {
        centre.multiply(joint.scale).applyQuaternion(joint.quaternion).add(joint.position)
        axis.applyQuaternion(joint.quaternion)
      }
      foot.height = centre.y - radius - length * Math.abs(axis.y) - offset * axis.y
      sole = Math.min(sole, foot.height)
      sum += foot.height
    }
    if (!Number.isFinite(sole)) return 0
    // Permit a flight phase above the gallop's front-foot strike height.
    const contact = MathUtils.lerp(sole, Math.min(sole, profile.runFloor), runWeight)
    if (profile.supports) {
      // The dog and alpaca stand with several feet floating above the
      // lowest one. Share the correction across the legs while at rest.
      // Release planted feet during a stride so the swing is unmodified.
      // Bound any correction while stopping mid-stride. A raised leg
      // must not pull the supporting limbs off the floor as it blends in.
      const level = Math.min(sum / toes.length, sole + 0.06)
      for (const { support, authored, height } of toes) {
        if (!support || !authored) continue
        authored.copy(support.position)
        if (standing <= 0) continue
        turn.identity()
        for (let n = support.parent; n && n !== body; n = n.parent) turn.premultiply(n.quaternion)
        axis.set(0, Math.max(-0.06, level - height) * standing, 0).applyQuaternion(turn.invert())
        support.position.add(axis)
      }
      return MathUtils.lerp(contact, level, standing)
    }
    // Only transfer weight from the paws to the flank once the animal
    // finishes rolling. Starting sooner pushes its legs through the floor.
    const curled = MathUtils.smoothstep(sleepWeight, 0.82, 1)
    return MathUtils.lerp(contact, maineCoon.sleepFloor, curled)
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
    let standing = 0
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
      if (!layer.pace) standing += layer.weight
      if (layer.name === 'run') running = layer.weight
      if (layer.name === 'sleep') sleeping = layer.weight
    }

    // Restore the mixer's exact output before applying another speech frame.
    // Three may skip writing unchanged quaternion keys.
    if (jaw && unposedJaw) jaw.quaternion.copy(unposedJaw)
    if (head && authoredHead) head.quaternion.copy(authoredHead)
    for (const { support, authored } of toes) if (support && authored) support.position.copy(authored)
    mixer.update(delta)
    if (head && authoredHead) {
      // The eyes are painted. Let the neck attend to a nearby visitor without
      // disturbing a stride, pulling a rear-facing head or changing the paws.
      authoredHead.copy(head.quaternion)
      const aim = Math.abs(look) < 1.45 ? MathUtils.clamp(look * 0.68, -0.36, 0.36) : 0
      yaw = delta ? MathUtils.damp(yaw, aim * idle.weight, 6, delta) : 0
      // The Labrador and alpaca have no jaw. A slow response to the voice envelope
      // accents phrases without pulling the muzzle away from the face.
      const speech = !jaw && Number.isFinite(speaking) ? MathUtils.clamp(speaking, 0, 1) * idle.weight : 0
      nod = delta ? MathUtils.damp(nod, speech * 0.065, 8, delta) : 0
      if (Math.abs(yaw) + nod > 1e-5) {
        turn.identity()
        for (let parent = head.parent; parent && parent !== body; parent = parent.parent)
          turn.premultiply(parent.quaternion)
        vertical.set(0, 1, 0).applyQuaternion(turn.invert())
        lateral.set(1, 0, 0).applyQuaternion(turn)
        head.quaternion.premultiply(turn.setFromAxisAngle(lateral, nod))
        head.quaternion.premultiply(turn.setFromAxisAngle(vertical, yaw))
      }
    }
    body.rotation.y = MathUtils.degToRad(maineCoon.sleepYaw) * sleeping
    body.position
      .set(-x, -floor(running, sleeping, standing), -z)
      .multiplyScalar(profile.scale)
      .applyQuaternion(body.quaternion)
    if (jaw && unposedJaw) {
      unposedJaw.copy(jaw.quaternion)
      const open = Number.isFinite(speaking) ? MathUtils.clamp(speaking, 0, 1) * (1 - sleeping) : 0
      mouth = MathUtils.damp(mouth, open, open > mouth ? 32 : 19, delta)
      jaw.rotateX(0.14 * mouth)
    }
  }

  function dispose() {
    if (jaw && unposedJaw) jaw.quaternion.copy(unposedJaw)
    yaw = nod = 0
    for (const { support, authored } of toes) if (support && authored) support.position.copy(authored)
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
