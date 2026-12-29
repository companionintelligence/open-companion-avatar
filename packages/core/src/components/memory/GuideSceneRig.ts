import { MorphTargetFaceRig } from '@ci-avatar/engine'
import * as THREE from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'

import { guideMouth, GuideVisemes, type Guide } from '../../services/face/guideSpeech'
import { ScheduledSpeechSource } from '../../services/face/speechSource'
import { AvatarOptions } from '../scene/avatar/AvatarOptions'
import { bipedBodyTracks } from '../scene/avatar/animationTrackBinding'
import { turnToFront } from '../scene/avatar/headLocate'
import { bindClip } from '../scene/avatar/motionLibrary'
import { SpeechPhrasing } from '../scene/avatar/speechPhrasing'

export const guideModels = {
  oscar: AvatarOptions['Rocketbox Male 07 Navy'],
  june: AvatarOptions['Rocketbox Female 07'],
  iris: AvatarOptions['Rocketbox Female 02']
}

export const guideMotions = (guide: Guide) =>
  guide === 'oscar'
    ? '/assets/animations/rocketbox/rocketbox-anims-male.glb'
    : '/assets/animations/rocketbox/rocketbox-anims-female.glb'

const styles = {
  oscar: {
    tempo: 0.84,
    rim: 0xa4eced,
    tilt: -0.038,
    smile: 0.32,
    offset: 0.71
  },
  june: { tempo: 0.94, rim: 0xffcea1, tilt: 0.05, smile: 0.39, offset: 1.56 },
  iris: { tempo: 0.89, rim: 0xc5cfff, tilt: -0.06, smile: 0.43, offset: 4.6 }
}

// Native TTS reports word starts on some devices. Local synthesis gives us a
// measured duration and a live playback envelope instead. Keep both clocks
// relative to the current utterance, never to the start of the conversation.
export class GuideSpeech {
  private readonly source = new ScheduledSpeechSource()
  private words: { index: number; end: number; start: number }[] = []
  private anchor = 0
  private offset = 0
  private span = 0
  private speed = 1
  private lastIndex = -1
  private revision = 0
  speaking = false
  listening = false
  thinking = false
  energy?: () => number
  position?: () => number

  set(speaking: boolean, text: string, now: number, rate = 1, duration?: number) {
    this.speaking = speaking
    this.words = []
    this.anchor = now
    this.offset = this.span = 0
    this.lastIndex = -1
    this.speed = Number.isFinite(rate) ? THREE.MathUtils.clamp(rate, 0.4, 3) : 1
    if (!speaking) {
      this.source.update(null)
      return
    }
    const words: string[] = []
    const wtimes: number[] = []
    const wdurations: number[] = []
    let start = 0
    for (const match of text.matchAll(/\S+/gu)) {
      const token = match[0]
      const word = token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
      if (!word) continue
      const duration = THREE.MathUtils.clamp(115 + word.length * 46, 155, 900)
      this.words.push({
        index: match.index,
        end: match.index + token.length,
        start
      })
      words.push(word)
      wtimes.push(start)
      wdurations.push(duration)
      this.span = start + duration
      start = this.span + (/[.?!…]["'”’)]*$/u.test(token) ? 260 : /[,;:]["'”’)]*$/u.test(token) ? 120 : 28)
    }
    if (duration && duration > 0 && Number.isFinite(duration) && this.span)
      this.speed = this.span / (duration * 1000)
    this.source.update({
      revision: ++this.revision,
      words,
      wtimes,
      wdurations
    })
  }

  boundary(index: number, now: number) {
    // Web Speech offsets are UTF-16 and may point after an opening quote.
    const word = this.words.find((w) => w.index <= index && index < w.end)
    if (!word || word.index <= this.lastIndex || now < this.anchor) return
    const elapsed = now - this.anchor
    if (this.lastIndex >= 0 && elapsed > 80 && elapsed < 1600) {
      const observed = THREE.MathUtils.clamp((word.start - this.offset) / elapsed, 0.4, 3)
      this.speed = THREE.MathUtils.lerp(this.speed, observed, 0.25)
    }
    this.anchor = now
    this.offset = word.start
    this.lastIndex = word.index
  }

  mouth(guide: Guide, now: number): Record<string, number> {
    if (!this.speaking) return {}
    const level = this.energy?.()
    if (level !== undefined && (!Number.isFinite(level) || level <= 0.01)) return {}
    // Use the audio clock when available. A slow render or suspended audio
    // context must not move the mouth ahead of the outgoing voice.
    const seconds = this.position?.()
    const elapsed = seconds !== undefined && Number.isFinite(seconds) ? seconds * 1000 : now - this.anchor
    const ms = this.offset + Math.max(0, elapsed) * this.speed
    const t = ms / 1000
    if (this.source.length && ms <= this.span) {
      const weights = this.source.weightsAt(t)
      if (level !== undefined) {
        // Playback silence closes the mouth. Never dilute b/p/m lip contact.
        for (const key of Object.keys(weights))
          if (key !== 'viseme:PP') weights[key] *= Math.min(1, Math.sqrt(level * 2))
        if (!Object.keys(weights).length) weights['viseme:aa'] = Math.min(level, 0.56)
      }
      return guideMouth(guide, weights)
    }
    // A slow native voice can run past the last estimated word. Keep a
    // gentle articulation until onend, without opening across punctuation.
    if (level !== undefined) return guideMouth(guide, { 'viseme:aa': Math.min(1, level) })
    if (this.source.length && ms < this.span + 200) return {}
    const pulse = 0.62 * Math.sin(12 * t) ** 2 + 0.32 * Math.sin(8.3 * t) ** 2
    return guideMouth(guide, {
      'viseme:aa': pulse,
      'viseme:O': 0.32 * Math.sin(5 * t) ** 2
    })
  }
}

function joint(root: THREE.Object3D, name: string) {
  const node = root.getObjectByName('Bip01_' + name)
  if (!node?.parent) throw new Error('Missing guide joint')
  const parent = node.parent
  const rest = node.quaternion.clone()
  const world = new THREE.Quaternion()
  const offset = new THREE.Quaternion()
  const angles = new THREE.Euler()
  return {
    node,
    // Apply a world-relative gaze in the space of the animated neck or head.
    aim(pitch: number, yaw: number, roll: number) {
      parent.getWorldQuaternion(world)
      offset.setFromEuler(angles.set(pitch, yaw, roll)).multiply(world)
      node.quaternion.copy(world.invert()).multiply(offset).multiply(rest)
    }
  }
}

export function guideRig(guide: Guide, root: THREE.Object3D, actions: Pick<GLTF, 'scene' | 'animations'>) {
  const style = styles[guide]
  turnToFront(root)
  const scene = new THREE.Scene()
  scene.add(root, new THREE.HemisphereLight(0xe4f4ff, 0x927775, 1.24))
  function light(colour: number, intensity: number, x: number, y: number, z: number) {
    const lamp = new THREE.DirectionalLight(colour, intensity)
    lamp.position.set(x, y, z)
    scene.add(lamp)
  }
  light(0xffeee0, 2.52, -2, 3, 3)
  light(0xe6f7ff, 0.96, 3, 0.5, 1)
  light(style.rim, 3.4, 1.2, 1.6, -1.7)
  const meshes: THREE.Mesh[] = []
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return
    meshes.push(node)
    for (const material of [node.material].flat()) {
      if (material.map) material.map.anisotropy = 4
      if (material.name.includes('opacity')) {
        material.alphaTest = 0.35
        material.transparent = false
        material.side = THREE.DoubleSide
      }
      material.metalness = 0
      material.roughness = 0.89
    }
  })
  const face = new MorphTargetFaceRig(meshes)
  const phrasing = new SpeechPhrasing()
  const previous = new GuideVisemes()
  const mixer = new THREE.AnimationMixer(root)
  function clip(name: string) {
    const source = actions.animations.find((a) => a.name === name)
    if (!source) throw new Error('Missing guide motion')
    const motion = bindClip(source, actions.scene, root, name)
    motion.tracks = bipedBodyTracks(motion.tracks)
    return mixer.clipAction(motion).play()
  }
  const idle = clip('idle_breathe')
  const talk = clip('talk').setEffectiveWeight(0)
  const listen = clip('listen').setEffectiveWeight(0)
  mixer.setTime(0.3)
  root.updateMatrixWorld(true)
  const head = joint(root, 'Head')
  const eyes = [joint(root, 'LEye'), joint(root, 'REye')]
  const center = eyes[0].node
    .getWorldPosition(new THREE.Vector3())
    .lerp(eyes[1].node.getWorldPosition(new THREE.Vector3()), 0.5)
  const camera = new THREE.PerspectiveCamera(24, 1, 0.02, 10)
  let t = 0
  let mix = 0
  let attention = 0
  let considering = 0
  return {
    scene,
    camera,
    face,
    resize(aspect: number) {
      const depth = THREE.MathUtils.clamp(0.9 / aspect, 1.42, 2.1)
      camera.aspect = aspect
      camera.position.set(center.x, center.y + 0.008, center.z + depth)
      camera.lookAt(center.x, center.y - 0.164 * depth + 0.12, center.z)
      camera.updateProjectionMatrix()
    },
    pose(now: number, dt: number, speech: GuideSpeech, still: boolean) {
      t += still ? 0 : dt
      const listenNow = speech.listening && !speech.speaking
      const thinkNow = speech.thinking && !speech.speaking && !listenNow
      mix = still ? 0 : THREE.MathUtils.damp(mix, speech.speaking ? 0.72 : 0, 4.7, dt)
      attention = still ? 0 : THREE.MathUtils.damp(attention, listenNow ? 0.62 : 0, 4.7, dt)
      considering = still ? 0 : THREE.MathUtils.damp(considering, thinkNow ? 1 : 0, 4.7, dt)
      idle.setEffectiveWeight(1 - mix - attention)
      talk.setEffectiveWeight(mix)
      listen.setEffectiveWeight(attention)
      mixer.setTime(t * style.tempo + style.offset)
      const mouth = speech.mouth(guide, now)
      previous.finish(mouth)
      for (const [key, level] of Object.entries(mouth)) face.write(key, level)
      const nod = phrasing.update(dt, speech.speaking, !still, guide)
      const beat = mix * Math.sin(2.61 * t) * Math.sin(0.87 * t)
      const glance = considering + (1 - considering - attention) * Math.max(0, Math.cos(t * 0.91 - 3.2)) ** 22
      const yaw = 0.032 * Math.sin(1.57 * t) + 0.115 * glance
      const pitch = nod + 0.019 * Math.sin(1.86 * t) + 0.037 * beat + 0.056 * considering + 0.04 * attention
      head.aim(pitch, yaw, style.tilt * (Math.sin(0.92 * t) + attention))
      for (const eye of eyes) eye.aim(-0.8 * pitch - 0.024, -0.8 * yaw + 0.108 * glance, 0)
      const blink = still ? 0 : Math.max(0, Math.cos(t * 2.09 + 0.45 * Math.sin(t * 1.8) - 2.7)) ** 85
      const smile = style.smile * (1 - 0.65 * mix) * (1 - (mouth['viseme:PP'] ?? 0))
      face.write('browInnerUp', 0.095 + 0.095 * beat + attention * 0.24 + considering * 0.09)
      for (const side of ['Left', 'Right']) {
        face.write('eyeBlink' + side, blink)
        face.write('eyeSquint' + side, (guide === 'iris' ? 0.19 : 0.11) * (1 - blink))
        face.write('mouthSmile' + side, smile)
        face.write('cheekSquint' + side, 0.14 + 0.3 * smile)
      }
    }
  }
}
