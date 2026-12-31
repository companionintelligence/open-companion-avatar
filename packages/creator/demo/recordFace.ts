import { Euler, Matrix4, Quaternion, type Object3D } from 'three'
import { faceReader, channels } from './portraitInput'
import { withPortraitVideo } from './portraitVideo'
import { bindVoiceClip, type VoiceTiming } from '../src/humanVoice'
import { composePerformance } from '../src/performanceMix'
import { animationClips } from '../src/motion'
import { faceTake } from '../src/faceTake'
import { jawWithAperture } from '../src/lipAperture'
import { perform } from '../src/performanceClip'
import type { Take } from '../src/performanceModel'

export type FaceRecording = { samples: Record<string, number>[]; fps: number; observed: number }
export type Layers = { body?: Take; face?: FaceRecording; voice?: VoiceTiming }
export type Performance = Take | FaceRecording | Layers
export function duration(t: Performance) {
  if ('samples' in t) return t.samples.length / t.fps
  if ('frames' in t) return t.frames / 20
  return Math.max(
    t.body ? t.body.frames / 20 : 0,
    t.face ? t.face.samples.length / t.face.fps : 0,
    t.voice?.duration ?? 0,
  )
}
export function clip(root: Object3D, t: Performance) {
  if ('samples' in t) return faceTake(root, t.samples, t.fps)
  if ('frames' in t) return perform(root, t)
  const face = t.face && faceTake(root, t.face.samples, t.face.fps)
  if (t.body) {
    const motion = perform(root, t.body)
    return face || t.voice ? composePerformance(root, motion, face, t.voice) : motion
  }
  if (t.voice) {
    const idle = root.animations.find((c) => c.name === 'Idle') ?? animationClips(root)[0]
    return composePerformance(root, bindVoiceClip(root, t.voice, idle), face, t.voice)
  }
  if (!face) throw Error('Select a performance layer.')
  return face
}

// Keep expression channels and relative rotations only. Video and audio
// are never put in the avatar, gallery, or backup.
export async function capturePerformance(
  file: File,
  status: (s: string) => void,
  signal: AbortSignal,
): Promise<FaceRecording> {
  return withPortraitVideo(file, signal, async (video, seek) => {
    const reader = await faceReader()
    signal.throwIfAborted()
    // Fit the sample grid to the source clock. Rounding the *duration* to a
    // whole 24 Hz frame would shorten or extend fractional phone clips.
    const total = Math.round(video.duration * 24),
      fps = total / video.duration
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw Error('Cannot read the video frame. Close other previews and try again.')
    const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    let inverse: Quaternion | undefined,
      last = -1,
      count = 0
    const samples: Array<Record<string, number>> = []
    for (let i = 0; i < total; i++) {
      await seek(i / fps)
      if (i % 4 === 0) status('Reading expressions  ·  ' + (i + 1) + ' / ' + total)
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const d = reader.detect(canvas)
      if (d.faceLandmarks.length > 1) throw Error('Use a video of just one person.')
      const matrix = d.facialTransformationMatrixes?.[0]?.data
      if (!matrix || !d.faceBlendshapes?.[0]) {
        // Count missing samples only, including at either end of the clip.
        if (i - last > fps * 0.5)
          throw Error('The face was lost for too long. Keep your face in frame.')
        continue
      }
      const q = new Quaternion()
        .setFromRotationMatrix(new Matrix4().extractRotation(new Matrix4().fromArray(matrix)))
        .normalize()
      inverse ??= q.clone().invert()
      const pose = new Euler().setFromQuaternion(q, 'YXZ')
      const a = new Euler().setFromQuaternion(q.multiply(inverse), 'YXZ')
      const values: Record<string, number> = { ...channels(d), pitch: a.x, yaw: a.y, roll: a.z }
      values.jawOpen = jawWithAperture(values, d.faceLandmarks[0], canvas, pose)
      // Interpolate between measured frames and hold at the edges.
      for (let k = last + 1; k < i; k++) {
        const frame: Record<string, number> = {}
        const t = (k - last) / (i - last)
        for (const name of Object.keys(values))
          frame[name] = (samples[last]?.[name] ?? values[name]) * (1 - t) + t * values[name]
        samples.push(frame)
      }
      samples.push(values)
      count++
      last = i
    }
    if (count < 0.82 * total) throw Error('Keep one well-lit face visible throughout the clip.')
    while (samples.length < total) samples.push(samples[last])
    return { samples, fps, observed: count }
  })
}

// An authored four-second rig check, independent of the user's photographs.
export function expressionCheck(): FaceRecording {
  const fps = 24
  const samples = Array.from({ length: fps * 4 }, (_, i) => {
    const t = i / fps
    const beat = (at: number, span: number) => Math.exp(-(((t - at) / span) ** 2))
    const grin = beat(1.25, 0.52),
      look = beat(0.7, 0.38),
      surprise = beat(2.2, 0.25)
    return {
      yaw: 0.34 * beat(0.94, 0.48) - 0.31 * beat(2.9, 0.52),
      pitch: 0.12 * beat(1.6, 0.23),
      roll: -0.07 * grin,
      mouthSmileLeft: 0.88 * grin,
      mouthSmileRight: 0.78 * grin,
      cheekSquintLeft: 0.45 * grin,
      cheekSquintRight: 0.42 * grin,
      eyeBlinkLeft: beat(0.38, 0.062) + beat(3.3, 0.074),
      eyeBlinkRight: beat(0.395, 0.074),
      browInnerUp: surprise * 0.72,
      browOuterUpLeft: 0.6 * surprise,
      browOuterUpRight: 0.65 * surprise,
      eyeWideLeft: 0.52 * surprise,
      eyeWideRight: 0.52 * surprise,
      eyeLookOutLeft: look * 0.38,
      eyeLookInRight: look * 0.38,
      jawOpen: 0.16 * grin + 0.58 * surprise + 0.23 * beat(2.68, 0.15),
      mouthPucker: 0.7 * beat(2.68, 0.2),
    }
  })
  return { samples, fps, observed: 0 }
}
