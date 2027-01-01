import { AnimationMixer, MathUtils, type AnimationClip, type Object3D } from 'three'
import {
  getIdleClip,
  ROCKETBOX_FEMALE_CLIPS,
  ROCKETBOX_MALE_CLIPS
} from '../../services/animation/config/animationClips'
import { isFeminineAvatar } from '../scene/avatar/AvatarOptions'
import { bipedBodyTracks } from '../scene/avatar/animationTrackBinding'
import { neuralBodyFor } from '../scene/avatar/orb/orbCatalog'
import type { PortraitSignal } from '../scene/avatar/orb/orbUniforms'

export function bodyFiles(source: string) {
  const body = neuralBodyFor(source)
  if (!body) throw Error('This portrait has no calibrated body')
  const female = isFeminineAvatar(body)
  const idle = getIdleClip(female ? ROCKETBOX_FEMALE_CLIPS : ROCKETBOX_MALE_CLIPS)
  return { female, files: [body, idle.path] }
}

type Line = Pick<PortraitSignal, 'startTime' | 'elapsed' | 'duration' | 'text' | 'reducedMotion'>

// Keep the face animation on the same sampled voice clock as the portrait.
// Only the skeleton moves here. Keep the long conversational gestures
// running across short sentence boundaries, rather than restarting a clip.
export function createCallMotion(scene: Object3D, animations: AnimationClip[]) {
  const mixer = new AnimationMixer(scene)
  function load(name: string, weight = 0) {
    const source = animations.find((clip) => clip.name === name)
    if (!source) throw Error('Missing call animation')
    const clip = source.clone()
    const neck = clip.tracks.filter((track) => /^Bip01_(Head|Neck)\.quaternion$/.test(track.name))
    clip.tracks = [...bipedBodyTracks(clip.tracks), ...neck]
    const action = mixer.clipAction(clip)
    action.weight = weight
    return action.play()
  }
  const idle = load('idle', 1)
  const talk = load('talk')
  // Both recordings open on a long standing hold. Start at the first
  // hand gesture, and let later replies continue the same performance.
  talk.time = 4
  const wave = load('wave')
  const actions = [idle, talk, wave]
  let previous = -1
  let waveTime = 0
  return {
    frame(delta: number, line: Line | null, gesture?: 'wave') {
      const dt = Math.min(0.1, delta)
      const active = line && line.elapsed >= 0 && line.elapsed < line.duration
      if (!line || line.startTime < 0 || line.reducedMotion) waveTime = 0
      if (line?.reducedMotion) {
        idle.weight = 1
        talk.weight = wave.weight = 0
        mixer.setTime(0)
        return
      }
      if (active && line.startTime !== previous) {
        previous = line.startTime
        if (gesture === 'wave' || /^(hello|hi|hey|goodbye|bye)\b/i.test(line.text.trim())) {
          wave.reset()
          waveTime = wave.getClip().duration - 0.4
        }
      }
      const target = waveTime > 0 ? wave : active ? talk : idle
      waveTime = Math.max(0, waveTime - dt)
      for (const action of actions) action.weight = MathUtils.damp(action.weight, action === target ? 1 : 0, 9, dt)
      talk.paused = target !== talk && talk.weight < 0.001
      mixer.update(dt)
    },
    dispose() {
      mixer.stopAllAction()
      mixer.uncacheRoot(scene)
    }
  }
}
