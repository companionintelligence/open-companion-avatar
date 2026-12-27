import * as T from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { AvatarOptions, isFeminineAvatar } from '../../avatar/AvatarOptions'
import { bipedBodyTracks } from '../../avatar/animationTrackBinding'
import { bindClip } from '../../avatar/motionLibrary'
import { strideInPlace } from './stride'
import { createContactRig, loadContactGestures, type ContactCue } from '../live/contactRig'
import type { Signal } from '../live/performance'
import { turnToFront } from '../../avatar/headLocate'
import type { DioramaId } from '../environmentTypes'
import { fade, pulse, radialMap, type V } from './kit'
import type { Articulation } from './voices'
import { castScale, duration, stories, walk as routeAt, type StoryFrame } from './stories'

export type Asset = { scene: T.Group; animations: T.AnimationClip[] }

// Different shirts on the same Rocketbox performer share a file stem.
// A visitor can change outfit midway through the scene. Recast only the
// colliding role and retain the same animation set and spoken identity.
const face = (file: string) => file.replace(/\.[^./]+\.glb$/, '.glb')

export function ensembleSkin(model: string, selected: string, alsoExclude: readonly string[] = []): string {
  const taken = new Set([selected, ...alsoExclude].map(face))
  if (!taken.has(face(model))) return model
  const standIns = isFeminineAvatar(model)
    ? ['Rocketbox Female 07', 'Rocketbox Female 01', 'Rocketbox Female 02', 'Rocketbox Female 09', 'Rocketbox Female 04'] as const
    : ['Rocketbox Male 07', 'Rocketbox Male 04', 'Rocketbox Male 05', 'Rocketbox Male 13', 'Rocketbox Male 09'] as const
  // There are up to four others on stage when a companion visits the field.
  const available = standIns.find(key => !taken.has(face(AvatarOptions[key])))!
  return AvatarOptions[available]
}

export function castFiles(id: DioramaId, selected: string) {
  const [lead, partner] = stories[id].cast.map(({ model }) => AvatarOptions[model])
  const a = ensembleSkin(lead, selected, [partner])
  return [a, ensembleSkin(partner, selected, [a]), ...castMoves()]
}

export function castMoves() {
  return ['male','female'].map(sex => `/assets/animations/rocketbox/rocketbox-anims-${sex}.glb`)
}

function makeClip(asset: Asset, body: T.Object3D, name: string) {
  const source = asset.animations.find(clip => clip.name === name)!
  const clip = bindClip(source, asset.scene, body, name)
  clip.tracks = bipedBodyTracks(clip.tracks)
  return clip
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
  const prefix = 'Bip01_' + side[0] + '_'
  const upper = model.getObjectByName(prefix + 'UpperArm')!
  const forearm = model.getObjectByName(prefix + 'Forearm')!
  const wrist = model.getObjectByName(prefix + 'Hand')!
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
  contact?: ContactCue
}

export function makeActor(stage: T.Group, avatar: Asset, moves: Asset[], index: 0 | 1,
  part: DioramaId | { model: string; scale: number }, gesturesUrl?: string) {
  const person = typeof part === 'string' ? stories[part].cast[index] : undefined
  const scale = typeof part === 'string' ? castScale : part.scale
  // A clone owns its skeleton and mixer. Geometry, materials and textures stay
  // in drei's cache and must survive a scene change or a second cast member.
  const body = clone(avatar.scene)
  turnToFront(body)
  const actor = new T.Group()
  actor.scale.setScalar(scale)
  actor.add(body)
  const shadow = new T.Mesh(new T.PlaneGeometry(1.9,1.35),new T.MeshBasicMaterial({
    map:radialMap(),color:'#130e19',opacity:.71,depthWrite:false,transparent:true
  }))
  shadow.rotation.x=-Math.PI/2
  shadow.raycast=()=>{}
  actor.add(shadow)
  stage.add(actor)
  const skeletons = new Set<T.Skeleton>()
  // Blended hair and eyelashes otherwise cast the entire rectangular card
  // into the shadow map. Keep the colour map and opacity from the GLB.
  const cutouts: T.Material[] = []
  const hair = (material: T.Material) => {
    if (!material.transparent || !material.name.endsWith('_opacity')) return material
    const copy = material.clone()
    copy.alphaTest = Math.max(copy.alphaTest, .1)
    cutouts.push(copy)
    return copy
  }
  body.traverse(node => {
    if (node instanceof T.SkinnedMesh) {
      node.material = Array.isArray(node.material) ? node.material.map(hair) : hair(node.material)
      node.castShadow = true
      node.frustumCulled = false
      skeletons.add(node.skeleton)
    }
  })
  const mixer = new T.AnimationMixer(body)
  const female = isFeminineAvatar(typeof part === 'string' ? AvatarOptions[stories[part].cast[index].model] : part.model)
  const bundle = moves[female ? 1 : 0]
  const walkClip = makeClip(bundle,body,'walk')
  const stride = strideInPlace(walkClip)
  // Give every performer a stable idle and blink phase. Several supporting
  // actors can share the same source clips without moving in unison.
  const identity = typeof part === 'string' ? stories[part].cast[index].name : part.model
  const seed = [...identity].reduce<number>((hash, c) => (31 * hash + c.charCodeAt(0)) >>> 0, index)
  const offset = (seed % 211) / 100
  const listening = makeClip(bundle, body, 'listen')
  const [walk, talk, listen, wave, opening] = [
    walkClip, makeClip(bundle, body, 'talk'), listening, makeClip(bundle, body, 'wave'), listening.clone()
  ].map(clip => {
    const action = mixer.clipAction(clip).play()
    action.paused = true
    return action
  })
  const joint = (name: string) => body.getObjectByName(name)!
  const feet = ['Bip01_L_Toe0','Bip01_R_Toe0','Bip01_L_Foot','Bip01_R_Foot'].map(joint)
  // Biped parents the clavicles under the neck. Turning it would drag both
  // shoulders away from the handle when the actor looks at the listener.
  const neck = joint('Bip01_Head')
  const neutral = neck.quaternion.clone()
  const eye = joint('Bip01_LEye') ?? neck
  let headYaw = 0
  let headPitch = 0
  const faces: T.Mesh[] = []
  body.traverse(mesh => {
    if (mesh instanceof T.Mesh && mesh.morphTargetDictionary && mesh.morphTargetInfluences) faces.push(mesh)
  })
  // Wave with one arm. Sample the opposite shoulder from the listening
  // take, so crossfading into the greeting never lifts both hands.
  const freeSide = 'Bip01_L_'
  const freeArm = ['UpperArm','Forearm','Hand'].map(name => joint(freeSide + name))
  const resting = freeArm.map(bone => bone.quaternion.clone())
  const hands = createContactRig(body)
  void loadContactGestures(gesturesUrl)
  const arm = armSolver(body, index ? 'Left' : 'Right')
  const world = new T.Vector3()
  let engagement = 0
  let lastPose = 0
  let interest = 0
  const subject = new T.Vector3()
  const guest = new T.Vector3()

  return {
    actor,
    pose(frame: Pose, target?: T.Vector3, speech?: Articulation, signal?: Signal) {
      const time = signal ? (performance.now() - signal.start) / 1000 : -1
      const reacting = signal && time >= 0 && time < 2.6
      if (reacting) {
        const pointing = signal.kind === 'inspect' || signal.kind === 'use'
        const grip = pointing ? pulse(time, .36, .76, 1.32, 1.85) * (signal.kind === 'use' ? 1 : .8) : 0
        frame = { ...frame, live: false, fixture: signal.at, prop: [...signal.at],
          firstGrip: index ? 0 : grip, secondGrip: index ? grip : 0, visitor: undefined }
      }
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
      if (reacting) {
        const turn = Math.atan2(signal.at[0] - here.x, signal.at[2] - here.z) - here.yaw
        here.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * pulse(time, 0, .62, 1.9, 2.6) * (1 - here.weight)
      }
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
      const greeting = reacting && signal.kind === 'wave'
      const waving = greeting ? pulse(time, 0, .32, 1.8, 2.4) : cue === 'wave' ? react * .89 : 0
      const shielding = cue === 'shield-eyes' ? react : 0
      const reset = frame.exploring ? 0 : (1 - attention) * fade(t, duration - 0.87, duration - 0.06)
      hands.restore()
      arm.restore()
      opening.time = offset % listening.duration
      walk.time = (here.distance / (stride * scale) % 1) * walkClip.duration
      talk.time = (t + asideTime * attention + offset) % talk.getClip().duration
      listen.time = (t + asideTime * attention + offset) % listen.getClip().duration
      wave.time = T.MathUtils.clamp(greeting ? time / 2.4 : (t - start) / (end - start), 0, 1) * wave.getClip().duration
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
      shadow.position.y=(floor+.007)/scale

      // Follow the other actor while listening, then look up at the reveal.
      if (frame.live !== undefined && interest > .001) target = subject
      const focus = frame.live !== undefined ? interest : target ? (1 - attention) * pulse(effect, 0.3, 1.2, 7.51, 8.76) : 0
      const inspect = grip * (1 - focus) * .78
      const gaze = (value: number, eye: number | undefined, user: number, item: number) =>
        T.MathUtils.lerp(T.MathUtils.lerp(T.MathUtils.lerp(value,eye ?? value,focus),user,respond),item,inspect)
      const dx = gaze(other.x,target?.x,guestX,prop[0]) - here.x
      const dz = gaze(other.z,target?.z,guestZ,prop[2]) - here.z
      // In live worlds the floor may climb several metres. Both the prop
      // and the visitor are expressed in stage space, as are the eyes here.
      const eyeY = stage.worldToLocal(eye.getWorldPosition(world)).y
      const dy = frame.live === undefined ? 1.26 - gaze(1.27,target?.y,1.32,prop[1])
        : eyeY - gaze(eyeY,target?.y,guest.y,prop[1])
      const look = Math.atan2(dx, dz) - here.yaw
      // As the target passes behind a shoulder, relax through neutral
      // instead of snapping 85 degrees at the atan2 seam.
      const angle = Math.atan2(Math.sin(look),Math.cos(look))
      const yaw = T.MathUtils.clamp(angle,-.74,.74)*(1-fade(Math.abs(angle),2.34,Math.PI))
      const tilt = T.MathUtils.clamp(Math.atan2(dy, Math.hypot(dx, dz)), -.49,.47)
      const future = frame.exploring || !person ? here : routeAt(person.route,(t+.165)%duration)
      const turn = future.yaw-here.yaw
      const lead = T.MathUtils.clamp(Math.atan2(Math.sin(turn),Math.cos(turn)),-.43,.43)*(1-attention)
      const nod = reacting && signal.kind === 'nod'
        ? .18 * pulse(time, .28, .55, .6, .92) + .1 * pulse(time, .94, 1.12, 1.18, 1.46)
        : .079*pulse(speaking,.27,.48,.5,.84)*(index === speaker ? .33 : 1)
      const glance = .042*Math.sin(2.39*clock+offset)*Math.cos(clock*.96)
      // Eyes pick up a new target before the head catches up. Keep filmed
      // performances seekable by evaluating them entirely from scene time.
      const trackYaw = yaw * (1 - .46 * grip)
      const scripted = frame.live === undefined
      headYaw = scripted ? trackYaw : T.MathUtils.damp(headYaw, trackYaw, 8, step)
      headPitch = scripted ? tilt : T.MathUtils.damp(headPitch, tilt, 9, step)
      const lookLeft = T.MathUtils.clamp(yaw - .84 * headYaw - glance, -.32, .32)
      const lookDown = T.MathUtils.clamp(tilt - .76 * headPitch, -.28, .28)
      const attitude = new T.Quaternion().setFromEuler(new T.Euler(
        headPitch + nod + talking * .045 * Math.sin(clock*6.7+offset),
        headYaw+lead+glance, .044*Math.sin(clock*1.53+offset)*(1-talking), 'YXZ'))
      const basis = neck.parent!.getWorldQuaternion(new T.Quaternion()).invert()
        .multiply(actor.getWorldQuaternion(new T.Quaternion()))
      const local = basis.clone().multiply(attitude).multiply(basis.invert())
      neck.quaternion.copy(neutral).slerp(local.multiply(neutral), (1 - .67*here.weight)*(1-reset))
      if (shielding) {
        const brow = actor.localToWorld(world.set(0.055, 1.61, 0.26))
        arm.grasp(stage, stage.worldToLocal(brow).toArray(), shielding)
      } else arm.grasp(stage, prop, grip)
      if (frame.contact) {
        const contact = frame.contact
        const target = stage.localToWorld(world.fromArray(contact.target)).toArray()
        hands.apply({ ...contact, target })
      } else if (waving) {
        hands.fingers({ hand: 'Right', gesture: 'Wave', weight: waving, grip: 0, progress: wave.time / wave.getClip().duration })
      } else if (grip > 0) {
        hands.fingers({ hand: index ? 'Left' : 'Right', gesture: signal?.kind === 'inspect' ? 'Point' : 'Handle',
          weight: grip, grip, progress: Math.max(0, time) / 1.85 })
      }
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
        shape('AA_VI_10_aa', (open-round) * .84)
        shape('AA_VI_13_O', round * .8)
        shape('AA_VI_07_SS', hiss * .82)
        shape('AA_VI_11_E', (open-round)*.16)
        shape('AK_09_EyeBlinkLeft', blink)
        shape('AK_10_EyeBlinkRight', blink*.98)
        shape('AK_11_EyeLookDownLeft', Math.max(0, lookDown))
        shape('AK_12_EyeLookDownRight', Math.max(0, lookDown))
        shape('AK_13_EyeLookInLeft', Math.max(0, -lookLeft))
        shape('AK_14_EyeLookInRight', Math.max(0, lookLeft))
        shape('AK_15_EyeLookOutLeft', Math.max(0, lookLeft))
        shape('AK_16_EyeLookOutRight', Math.max(0, -lookLeft))
        shape('AK_17_EyeLookUpLeft', Math.max(0, -lookDown))
        shape('AK_18_EyeLookUpRight', Math.max(0, -lookDown))
        shape('AK_03_BrowInnerUp', .22*react+.14*talking+.13*respond)
        shape('AK_04_BrowOuterUpLeft', .11*talking)
        shape('AK_20_EyeSquintRight', .12*focus)
        shape('AK_19_EyeSquintLeft', .12*focus)
        const smile = (.063 + .29*respond + .18*react + .09*fade(effect,4,6))*(1-.65*amount)
        shape('AK_44_MouthSmileLeft', smile)
        shape('AK_45_MouthSmileRight', smile*.93)
      }
    },
    dispose() {
      actor.removeFromParent()
      shadow.geometry.dispose()
      shadow.material.map?.dispose()
      shadow.material.dispose()
      mixer.stopAllAction()
      mixer.uncacheRoot(body)
      for (const skeleton of skeletons) skeleton.dispose()
      for (const material of cutouts) material.dispose()
    }
  }
}
