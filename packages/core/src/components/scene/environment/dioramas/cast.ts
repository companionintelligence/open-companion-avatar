import * as T from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { AvatarOptions, isFeminineAvatar } from '../../avatar/AvatarOptions'
import { bindAnimationClipToModel } from '../../avatar/animationTrackBinding'
import { GLB_ALL_CLIPS } from '../../../../services/animation/config/animationClips'
import type { DioramaId } from '../environmentTypes'
import { fade, pulse, type V } from './kit'
import type { Articulation } from './voices'
import { castScale, duration, stories, walk as routeAt, type StoryFrame } from './stories'

export type Asset = { scene: T.Group; animations: T.AnimationClip[] }

export function castFiles(id: DioramaId, selected: string) {
  const models = stories[id].cast.map(({ model }) => {
    const path = AvatarOptions[model]
    if (path !== selected) return path
    // Keep the visitor's chosen face out of the supporting cast.
    return !isFeminineAvatar(path)
      ? AvatarOptions[model === 'Trevor' ? 'Brad' : 'Trevor']
      : AvatarOptions['Tess']
  })
  return [...models, ...castMoves()]
}

export function castMoves() {
  return ['walking', 'Waving', 'Talking', 'idle-stable', 'F_Talking_Variations_001', 'F_Standing_Idle_001']
    .map(key => GLB_ALL_CLIPS[key].path)
}

function makeClip(asset: Asset, body: T.Object3D, name: string) {
  const clip = bindAnimationClipToModel(asset.animations[0], body, name, { sourceRoot: asset.scene, dropHeadAndNeck: true })
  const hips = clip.tracks.find(t => t.name === 'Hips.position')
  const stride = hips ? Math.hypot(hips.values.at(-3)! - hips.values[0], hips.values.at(-1)! - hips.values[2]) : 0
  if (hips) {
    // Capture files may start metres from the origin. Retain local sway and
    // vertical weight transfer, and let the route supply all net travel.
    for (let axis = 0; axis < 3; axis++) {
      const from = hips.values[axis]
      const delta = hips.values[hips.values.length - 3 + axis] - from
      const neutral = body.getObjectByName('Hips')!.position.getComponent(axis)
      hips.times.forEach((t, i) => {
        hips.values[3 * i + axis] += neutral - from - delta * t / clip.duration
      })
    }
  }
  return { clip, stride }
}

// Swing a bone in its parent's frame. Use the actual joint vectors rather
// than assuming a particular bind axis or left/right bone roll.
function aim(bone: T.Object3D, child: T.Object3D, end: T.Vector3, blend: number) {
  const pivot = bone.getWorldPosition(new T.Vector3())
  const now = child.getWorldPosition(new T.Vector3()).sub(pivot).normalize()
  const next = end.clone().sub(pivot).normalize()
  const parent = bone.parent!.getWorldQuaternion(new T.Quaternion())
  const q = new T.Quaternion().setFromUnitVectors(now, next)
  q.premultiply(parent.clone().invert()).multiply(parent).multiply(bone.quaternion)
  bone.quaternion.slerp(q, blend)
}

function armSolver(model: T.Object3D, side: 'Left' | 'Right') {
  const upper = model.getObjectByName(side + 'Arm')!
  const forearm = model.getObjectByName(side + 'ForeArm')!
  const wrist = model.getObjectByName(side + 'Hand')!
  const upperPose = upper.quaternion.clone()
  const forearmPose = forearm.quaternion.clone()
  return {
    restore() {
      upper.quaternion.copy(upperPose)
      forearm.quaternion.copy(forearmPose)
    },
    grasp(stage: T.Group, prop: V, weight: number) {
      upperPose.copy(upper.quaternion)
      forearmPose.copy(forearm.quaternion)
      if (weight === 0) return
      const shoulder = upper.getWorldPosition(new T.Vector3())
      const direction = stage.localToWorld(new T.Vector3(...prop)).sub(shoulder)
      const scale = model.getWorldScale(new T.Vector3()).x
      const a = forearm.position.length() * scale
      const b = wrist.position.length() * scale
      // Stop a palm length short of the centre of the prop. At the handoff
      // both actors reach the same handle from opposite sides.
      const d = T.MathUtils.clamp(direction.length() - 0.105 * scale, Math.abs(a - b) + 0.001, a + b - 0.001)
      direction.normalize()
      const along = (a * a - b * b + d * d) / (2 * d)
      const pole = new T.Vector3(side === 'Left' ? 0.6 : -0.6, -1, -0.34)
        .applyQuaternion(model.getWorldQuaternion(new T.Quaternion()))
      pole.addScaledVector(direction, -pole.dot(direction)).normalize()
      const elbow = shoulder.clone().addScaledVector(direction, along)
        .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)))
      aim(upper, forearm, elbow, weight)
      aim(forearm, wrist, shoulder.addScaledVector(direction, d), weight)
    }
  }
}

type Pose = Omit<StoryFrame, 'line' | 'owner'> & {
  line: Partial<StoryFrame['line']>
  live?: boolean
  visitor?: T.Vector3
  fixture?: readonly number[]
  ground?: number
}

export function makeActor(stage: T.Group, avatar: Asset, moves: Asset[], index: 0 | 1,
  part: DioramaId | { model: string; scale: number }) {
  const person = typeof part === 'string' ? stories[part].cast[index] : undefined
  const scale = typeof part === 'string' ? castScale : part.scale
  // A clone owns its skeleton and mixer. Geometry, materials and textures stay
  // in drei's cache and must survive a scene change or a second cast member.
  const body = clone(avatar.scene)
  const actor = new T.Group()
  actor.scale.setScalar(scale)
  actor.add(body)
  stage.add(actor)
  const skeletons = new Set<T.Skeleton>()
  body.traverse(node => {
    if (node instanceof T.SkinnedMesh) {
      node.castShadow = true
      node.frustumCulled = false
      skeletons.add(node.skeleton)
    }
  })
  const mixer = new T.AnimationMixer(body)
  const female = isFeminineAvatar(typeof part === 'string' ? AvatarOptions[stories[part].cast[index].model] : part.model)
  const { clip: walkClip, stride: travel } = makeClip(moves[0], body, 'walk')
  const stride = travel > .1 ? travel : 1.38
  const offset = ((person?.name ?? 'Partner').charCodeAt(0) * .23 + index * .7) % 2.11
  const listening = makeClip(moves[female ? 5 : 3], body, 'listen').clip
  const [walk, talk, listen, wave, opening] = [
    walkClip, makeClip(moves[female ? 4 : 2], body, 'talk').clip, listening, makeClip(moves[1], body, 'wave').clip, listening.clone()
  ].map(clip => {
    const action = mixer.clipAction(clip).play()
    action.paused = true
    return action
  })
  const joint = (name: string) => body.getObjectByName(name)!
  const feet = ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot'].map(joint)
  const neck = joint('Neck')
  const neutral = neck.quaternion.clone()
  const faces: T.Mesh[] = []
  body.traverse(mesh => {
    if (mesh instanceof T.Mesh && mesh.morphTargetDictionary && mesh.morphTargetInfluences) faces.push(mesh)
  })
  // Wave with one arm. Sample the opposite shoulder from the listening
  // take, so crossfading into the greeting never lifts both hands.
  const freeSide = index ? 'Right' : 'Left'
  const freeArm = ['Arm','ForeArm','Hand'].map(name => joint(freeSide + name))
  const resting = freeArm.map(bone => bone.quaternion.clone())
  const arm = armSolver(body, index ? 'Left' : 'Right')
  const world = new T.Vector3()
  let engagement = 0
  let lastPose = 0
  let interest = 0
  const subject = new T.Vector3()
  const guest = new T.Vector3()

  return {
    actor,
    pose(frame: Pose, target?: T.Vector3, speech?: Articulation) {
      const { t, a, b, speaker, speaking, prop, effect } = frame
      const [mark, other] = index ? [b, a] : [a, b]
      if (frame.visitor) guest.copy(frame.visitor)
      if (frame.fixture) subject.fromArray(frame.fixture)
      const step = T.MathUtils.clamp(t - lastPose, 0, .1)
      engagement = T.MathUtils.damp(engagement, frame.visitor ? 1 : 0, 6, step)
      interest = T.MathUtils.damp(interest, frame.fixture ? .88 : 0, 4, step)
      lastPose = t
      const attention = frame.live !== undefined ? engagement * (1 - mark.weight) : frame.attention
      const { asideTime } = frame
      const guestX = frame.live === undefined ? -1.48 : guest.x
      const guestZ = frame.live === undefined ? 1.32 : guest.z
      const here = { ...mark, weight: mark.weight * (frame.live !== undefined ? 1 : 1 - attention) }
      const grip = index ? frame.secondGrip : frame.firstGrip
      actor.position.set(here.x, 0, here.z)
      const audience = Math.atan2(guestX - here.x, guestZ - here.z) - here.yaw
      const respond = attention * (1 - grip) * (frame.line.reply === 0 || index === speaker ? 1 : .34)
      here.yaw += T.MathUtils.clamp(Math.atan2(Math.sin(audience), Math.cos(audience)), -1.52, 1.52) * respond
      actor.rotation.y = here.yaw
      const clock = t + asideTime
      const talking = speaker === index && frame.live ? fade(speaking, -.06, .16) : speaker === index ? (frame.line.turn === undefined
        ? pulse(speaking, 0, .21, 2.32, 2.65) : attention * fade(speaking, -.1, .21)) : 0
      const reaction = !frame.exploring ? person?.reaction : undefined
      const [cue, start, end] = reaction ?? [undefined, 0, 1]
      const react = reaction ? (1 - attention) * pulse(t, start, start + 0.35, end - 0.37, end) : 0
      const waving = cue === 'wave' ? react * .89 : 0
      const shielding = cue === 'shield-eyes' ? react : 0
      const reset = frame.exploring ? 0 : (1 - attention) * fade(t, duration - 0.87, duration - 0.06)
      arm.restore()
      opening.time = offset % listening.duration
      walk.time = (here.distance / (stride * scale) % 1) * walkClip.duration
      talk.time = (t + asideTime * attention + offset) % talk.getClip().duration
      listen.time = (t + asideTime * attention + offset) % listen.getClip().duration
      wave.time = T.MathUtils.clamp((t - start) / (end - start), 0, 1) * wave.getClip().duration
      const standing = (1 - here.weight) * (1 - reset)
      walk.setEffectiveWeight(here.weight)
      opening.setEffectiveWeight(reset)
      const gesture = talking * (.57 + .13 * Math.sin(clock*3.4 + offset)) * (1-.39*grip)
      if (waving) {
        wave.setEffectiveWeight(0)
        talk.setEffectiveWeight(0)
        listen.setEffectiveWeight(standing)
        mixer.update(0)
        freeArm.forEach((bone,i) => resting[i].copy(bone.quaternion))
      }
      wave.setEffectiveWeight(standing * waving)
      talk.setEffectiveWeight(standing * (1 - waving) * gesture)
      listen.setEffectiveWeight(standing * (1 - waving) * (1 - gesture))
      mixer.update(0)
      if (waving) freeArm.forEach((bone,i) => bone.quaternion.slerp(resting[i],waving))
      let floor = Infinity
      for (const foot of feet) {
        const y = stage.worldToLocal(foot.getWorldPosition(world)).y
        floor = Math.min(floor, y - (foot.name.endsWith('Foot') ? 0.082 : 0.015) * scale)
      }
      actor.position.y = (frame.ground ?? 0) - floor

      // Follow the other actor while listening, then look up at the reveal.
      if (frame.live !== undefined && interest > .001) target = subject
      const focus = frame.live !== undefined ? interest : target ? (1 - attention) * pulse(effect, 0.3, 1.2, 7.51, 8.76) : 0
      const inspect = grip * (1 - focus) * .78
      const gaze = (value: number, eye: number | undefined, user: number, item: number) =>
        T.MathUtils.lerp(T.MathUtils.lerp(T.MathUtils.lerp(value,eye ?? value,focus),user,respond),item,inspect)
      const dx = gaze(other.x,target?.x,guestX,prop[0]) - here.x
      const dz = gaze(other.z,target?.z,guestZ,prop[2]) - here.z
      const dy = 1.26 - gaze(1.27,target?.y,1.32,prop[1])
      const look = Math.atan2(dx, dz) - here.yaw
      // As the target passes behind a shoulder, relax through neutral
      // instead of snapping 85 degrees at the atan2 seam.
      const angle = Math.atan2(Math.sin(look),Math.cos(look))
      const yaw = T.MathUtils.clamp(angle,-.74,.74)*(1-fade(Math.abs(angle),2.34,Math.PI))
      const tilt = T.MathUtils.clamp(Math.atan2(dy, Math.hypot(dx, dz)), -.49,.47)
      const future = frame.exploring || !person ? here : routeAt(person.route,(t+.165)%duration)
      const turn = future.yaw-here.yaw
      const lead = T.MathUtils.clamp(Math.atan2(Math.sin(turn),Math.cos(turn)),-.43,.43)*(1-attention)
      const nod = .079*pulse(speaking,.27,.48,.5,.84)*(index === speaker ? .33 : 1)
      const glance = .042*Math.sin(2.39*clock+offset)*Math.cos(clock*.96)
      const attitude = new T.Quaternion().setFromEuler(new T.Euler(
        tilt + nod + talking * .045 * Math.sin(clock*6.7+offset),
        yaw*(1-.46*grip)+lead+glance, .044*Math.sin(clock*1.53+offset)*(1-talking), 'YXZ'))
      const basis = neck.parent!.getWorldQuaternion(new T.Quaternion()).invert()
        .multiply(actor.getWorldQuaternion(new T.Quaternion()))
      const local = basis.clone().multiply(attitude).multiply(basis.invert())
      neck.quaternion.copy(neutral).slerp(local.multiply(neutral), (1 - .67*here.weight)*(1-reset))
      if (shielding) {
        const brow = actor.localToWorld(world.set(0.055, 1.61, 0.26))
        arm.grasp(stage, stage.worldToLocal(brow).toArray(), shielding)
      } else arm.grasp(stage, prop, grip)
      const voice = speech && index === speaker ? speech : undefined
      const amount = voice?.amplitude ?? talking * (.41+.24*Math.sin(clock*24)+.14*Math.sin(clock*41))
      const hiss = amount * (voice?.fricative ?? 0)
      const open = amount-hiss*.9
      const round = open*(voice?.round ?? .45)
      const eyeTime = (clock+offset*3.3)%9.83
      const close = (when: number) => pulse(eyeTime,when,when+.06,when+.077,when+.187)
      const blink = Math.max(close(.62),close(4.13),close(7.06))
      for (const face of faces) {
        const shape = (key: string, value: number) => {
          const i = face.morphTargetDictionary![key]
          if (i !== undefined) face.morphTargetInfluences![i] = value
        }
        const detailed = face.morphTargetDictionary!.viseme_aa !== undefined
        shape('mouthOpen', open * (detailed ? .17 : .62))
        shape('viseme_aa', (open-round) * .57)
        shape('viseme_O', round * .56)
        shape('viseme_SS', hiss * .82)
        shape('viseme_E', (open-round)*.28)
        shape('eyeBlinkLeft', blink)
        shape('eyeBlinkRight', blink*.98)
        shape('browInnerUp', .22*react+.14*talking+.13*respond)
        shape('browOuterUpLeft', .11*talking)
        shape('eyeSquintRight', .12*focus)
        shape('eyeSquintLeft', .12*focus)
        shape('mouthSmile', (.063 + .29*respond + .18*react + .09*fade(effect,4,6))*(1-.65*amount))
      }
    },
    dispose() {
      actor.removeFromParent()
      mixer.stopAllAction()
      mixer.uncacheRoot(body)
      for (const skeleton of skeletons) skeleton.dispose()
    }
  }
}
