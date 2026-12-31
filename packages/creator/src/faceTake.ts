import {
  AnimationClip,
  Euler,
  MathUtils,
  Mesh,
  Quaternion,
  QuaternionKeyframeTrack,
  type Object3D,
} from 'three'
import { facialPose } from './humanFaceMotion'
import { bindVoiceClip } from './humanVoice'
import { animationClips } from './motion'

type Frame = Record<string, number>

// Zero-phase smoothing keeps the original time of the motion. Suppress an
// isolated tracker spike in head angles more than a genuinely fast eyelid.
function signal(frames: Frame[], key: string, fps: number) {
  const head = ['pitch', 'yaw', 'roll'].includes(key)
  const blink = key.startsWith('eyeBlink')
  const sigma = fps * (head ? 0.033 : blink ? 0.009 : 0.018)
  const radius = Math.ceil(2 * sigma)
  const values = frames.map((frame) => {
    const value = frame[key] ?? 0
    if (!Number.isFinite(value)) throw Error('Invalid measured face movement.')
    return head ? MathUtils.clamp(value, -1.35, 1.35) : MathUtils.clamp(value, 0, 1)
  })
  const sample = (i: number) => values[MathUtils.clamp(i, 0, values.length - 1)]
  return values.map((_, i) => {
    let sum = 0,
      weight = 0
    for (let k = -radius; k <= radius; k++) {
      const center = sample(i + k)
      const a = sample(i + k - 1),
        b = sample(i + k + 1)
      const v = head
        ? MathUtils.clamp(center, Math.min(a, b) - 0.08, Math.max(a, b) + 0.08)
        : center
      const w = Math.exp(-0.5 * (k / sigma) ** 2)
      sum += w * v
      weight += w
    }
    return sum / weight
  })
}

/** Build a seekable clip from uniformly sampled blendshapes. Angles are
 * relative to the neutral head in rig coordinates, in radians. No pixels,
 * landmarks, camera identifiers or raw capture records are embedded. */
export function faceTake(root: Object3D, frames: Frame[], fps: number): AnimationClip {
  if (!Number.isFinite(fps) || fps < 5 || fps > 60 || frames.length < 2 || frames.length > 60 * fps)
    throw Error('Choose 2 or more frames at 5–60 fps, up to 60 seconds.')
  const face = root.getObjectByName('Expression') ?? root.getObjectByName('CapturedFace')
  const head = root.getObjectByName('Head')
  if (!head || !(face instanceof Mesh) || !face.morphTargetDictionary)
    throw Error('Choose an avatar with a fitted face.')
  const duration = frames.length / fps
  const times = Float32Array.from({ length: frames.length + 1 }, (_, i) => i / fps)
  const poses: Frame[] = frames.map(() => ({}))
  for (const key of Object.keys(face.morphTargetDictionary)) {
    if (!frames.some((frame) => Object.hasOwn(frame, key))) continue
    signal(frames, key, fps).forEach((value, i) => (poses[i][key] = value))
  }
  const pitch = signal(frames, 'pitch', fps),
    yaw = signal(frames, 'yaw', fps),
    roll = signal(frames, 'roll', fps)
  const samples = poses.map(facialPose)
  samples.push(samples.at(-1)!)
  // Retiming the idle body gives the captured head a relaxed stance and
  // breathing. Body generation is independent of custom clip export.
  const idle = root.animations.find((c) => c.name === 'Idle') ?? animationClips(root)[0]
  const clip = bindVoiceClip(root, { duration, times, frames: samples }, idle)
  clip.name = 'Face capture'
  clip.tracks = clip.tracks.filter((track) => track.name !== 'Head.quaternion')
  const values = new Float32Array(times.length * 4)
  const q = new Quaternion(),
    euler = new Euler()
  for (let i = 0; i < times.length; i++) {
    const j = Math.min(i, frames.length - 1)
    q.setFromEuler(euler.set(pitch[j], yaw[j], roll[j], 'YXZ'))
      .premultiply(head.quaternion)
      .normalize()
      .toArray(values, 4 * i)
  }
  clip.tracks.push(new QuaternionKeyframeTrack('Head.quaternion', times, values))
  return clip
}
