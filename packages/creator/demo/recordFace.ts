import { Euler, Matrix4, Quaternion, type Object3D } from 'three'
import { faceReader, channels } from './portraitInput'
import { faceTake } from '../src/faceTake'
import { perform } from '../src/performanceClip'
import type { Take } from '../src/performanceModel'

export type FaceRecording = { samples: Record<string, number>[]; fps: number; observed: number }
export type Performance = Take | FaceRecording
export function duration(t: Performance) {
  return 'samples' in t ? t.samples.length / t.fps : t.frames / 20
}
export function clip(root: Object3D, t: Performance) {
  return 'samples' in t ? faceTake(root, t.samples, t.fps) : perform(root, t)
}

// Keep expression channels and relative rotations only. Video and audio
// are never put in the avatar, gallery, or backup.
export async function capturePerformance(
  file: File,
  status: (s: string) => void,
  signal: AbortSignal,
): Promise<FaceRecording> {
  if (!/video\/(mp4|webm|quicktime)/i.test(file.type) || file.size > 128 * 1024 ** 2)
    throw Error('Choose a short MP4, WebM or MOV video up to 128 MiB.')
  const reader = await faceReader()
  const video = document.createElement('video'),
    url = URL.createObjectURL(file)
  video.muted = true
  video.playsInline = true
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  function wait(event: string) {
    signal.throwIfAborted()
    return new Promise<void>((ok, fail) => {
      const timer = window.setTimeout(stop, 12000)
      function done() {
        clear()
        ok()
      }
      function stop() {
        clear()
        fail(Error('Video decoding interrupted. Try a local MP4 or WebM file.'))
      }
      function clear() {
        video.removeEventListener(event, done)
        video.removeEventListener('error', stop)
        signal.removeEventListener('abort', stop)
        window.clearTimeout(timer)
      }
      video.addEventListener(event, done)
      video.addEventListener('error', stop)
      signal.addEventListener('abort', stop)
    })
  }
  try {
    const loaded = wait('loadeddata')
    video.src = url
    await loaded
    if (!Number.isFinite(video.duration) || video.duration < 0.5 || video.duration > 12.02)
      throw Error('Choose 0.5–12 seconds. Start facing the camera.')
    const fps = 24,
      total = Math.round(video.duration * fps)
    const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    let inverse: Quaternion | undefined,
      last = -1,
      count = 0
    const samples: Array<Record<string, number>> = []
    for (let i = 0; i < total; i++) {
      signal.throwIfAborted()
      if (i) {
        const seek = wait('seeked')
        video.currentTime = i / fps
        await seek
      }
      if (i % 4 === 0) status('Reading expressions  ·  ' + (i + 1) + ' / ' + total)
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const d = reader.detect(canvas)
      if (d.faceLandmarks.length > 1) throw Error('Use a video of just one person.')
      const matrix = d.facialTransformationMatrixes?.[0]?.data
      if (!matrix || !d.faceBlendshapes?.[0]) continue
      const q = new Quaternion()
        .setFromRotationMatrix(new Matrix4().extractRotation(new Matrix4().fromArray(matrix)))
        .normalize()
      inverse ??= q.clone().invert()
      const a = new Euler().setFromQuaternion(q.multiply(inverse), 'YXZ')
      const values: Record<string, number> = { ...channels(d), pitch: a.x, yaw: a.y, roll: a.z }
      // Linear interpolation fills brief detector dropouts. Long gaps would
      // invent a performance and are rejected instead.
      if (i - last > fps * 0.5)
        throw Error('The face was lost for too long. Keep your face in frame.')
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
    if (count < 0.82 * total || total - 1 - last > fps * 0.5)
      throw Error('Keep one well-lit face visible throughout the clip.')
    while (samples.length < total) samples.push(samples[last])
    return { samples, fps, observed: count }
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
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
