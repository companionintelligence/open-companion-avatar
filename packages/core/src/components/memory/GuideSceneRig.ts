import { MorphTargetFaceRig } from '@ci-avatar/engine'
import * as THREE from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'

import { guideMouth, GuideVisemes, type Guide } from '../../services/face/guideSpeech'
import { ScheduledSpeechSource } from '../../services/face/speechSource'
import { bipedBodyTracks } from '../scene/avatar/animationTrackBinding'
import { turnToFront } from '../scene/avatar/headLocate'
import { bindClip } from '../scene/avatar/motionLibrary'
import { SpeechPhrasing } from '../scene/avatar/speechPhrasing'

const styles = {
  oscar: { tempo: 0.84, rim: 0xa4eced, tilt: -0.038, smile: 0.32, offset: 0.71 },
  june: { tempo: 0.94, rim: 0xffcea1, tilt: 0.05, smile: 0.39, offset: 1.56 },
  iris: { tempo: 0.89, rim: 0xc5cfff, tilt: -0.06, smile: 0.43, offset: 4.6 }
}

// Browser voices report word boundaries on some devices. Estimate only the intervals
// between those events. No text, speech or references to the scene leave this component.
export class GuideSpeech {
  private readonly source = new ScheduledSpeechSource()
  private words: { index: number; start: number }[] = []
  private started = 0
  private revision = 0
  speaking = false

  set(speaking: boolean, text: string, now: number) {
    this.speaking = speaking
    this.words = []
    this.started = now
    if (!speaking) {
      this.source.update(null)
      return
    }
    const words: string[] = []
    const wtimes: number[] = []
    const wdurations: number[] = []
    let start = 0
    for (const match of text.matchAll(/\S+/gu)) {
      const word = match[0]
      const duration = THREE.MathUtils.clamp(115 + word.length * 46, 155, 900)
      this.words.push({ index: match.index, start })
      words.push(word)
      wtimes.push(start)
      wdurations.push(duration)
      start += duration + (/[.?!]$/.test(word) ? 260 : /[,;]$/.test(word) ? 120 : 28)
    }
    this.source.update({ revision: ++this.revision, words, wtimes, wdurations })
  }

  boundary(index: number, now: number) {
    const word = this.words.find((w) => w.index === index)
    if (word) this.started = now - word.start
  }

  mouth(guide: Guide, now: number): Record<string, number> {
    if (!this.speaking) return {}
    const t = Math.max(0, (now - this.started) / 1000)
    if (this.source.length) return guideMouth(guide, this.source.weightsAt(t))
    // Browsers without a transcript can still animate an active speaking interval.
    const pulse = 0.62 * Math.sin(12 * t) ** 2 + 0.32 * Math.sin(8.3 * t) ** 2
    return guideMouth(guide, { 'viseme:aa': pulse, 'viseme:O': 0.32 * Math.sin(5 * t) ** 2 })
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
  const talk = clip(guide === 'june' ? 'listen' : 'talk').setEffectiveWeight(0)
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
  return {
    scene,
    camera,
    resize(aspect: number) {
      const depth = THREE.MathUtils.clamp(1.11 / aspect, 1.48, 2.55)
      camera.aspect = aspect
      camera.position.set(center.x, center.y + 0.008, center.z + depth)
      camera.lookAt(center.x, center.y - 0.164 * depth + 0.12, center.z)
      camera.updateProjectionMatrix()
    },
    pose(now: number, dt: number, speech: GuideSpeech, still: boolean) {
      t += still ? 0 : dt
      mix = still ? 0 : THREE.MathUtils.damp(mix, speech.speaking ? 0.76 : 0, 4.7, dt)
      idle.setEffectiveWeight(1 - mix)
      talk.setEffectiveWeight(mix)
      mixer.setTime(t * style.tempo + style.offset)
      const mouth = speech.mouth(guide, now)
      previous.finish(mouth)
      for (const [key, level] of Object.entries(mouth)) face.write(key, level)
      const nod = phrasing.update(dt, speech.speaking, !still, guide)
      const beat = mix * Math.sin(2.61 * t) * Math.sin(0.87 * t)
      const glance = Math.max(0, Math.cos(t * 0.91 - 3.2)) ** 22
      const yaw = 0.032 * Math.sin(1.57 * t) + 0.055 * glance
      const pitch = nod + 0.019 * Math.sin(1.86 * t) + 0.037 * beat
      head.aim(pitch, yaw, style.tilt * Math.sin(0.92 * t))
      for (const eye of eyes) eye.aim(-0.8 * pitch - 0.024, -0.8 * yaw + 0.108 * glance, 0)
      const blink = Math.max(0, Math.cos(t * 2.09 + 0.45 * Math.sin(t * 1.8) - 2.7)) ** 85
      const smile = style.smile * (1 - 0.65 * mix) * (1 - (mouth['viseme:PP'] ?? 0))
      face.write('browInnerUp', 0.095 + 0.095 * beat)
      for (const side of ['Left', 'Right']) {
        face.write('eyeBlink' + side, blink)
        face.write('eyeSquint' + side, (guide === 'iris' ? 0.19 : 0.11) * (1 - blink))
        face.write('mouthSmile' + side, smile)
        face.write('cheekSquint' + side, 0.14 + 0.3 * smile)
      }
    }
  }
}
