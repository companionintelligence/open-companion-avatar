import { AnimationClip, Mesh, NumberKeyframeTrack, type Object3D } from 'three'
import { ARKIT_52 } from '../../services/face/facialTiers'

type Channels = Record<string, number>
export type FaceTake = { frames: Channels[]; duration: number; observed: number }

export function lookWeights(value: number): Channels {
  return value < 0
    ? { eyeLookInLeft: -value, eyeLookOutRight: -value }
    : { eyeLookOutLeft: value, eyeLookInRight: value }
}

const mix = (a: Channels, b: Channels, t: number): Channels => {
  const weights: Channels = {}
  for (const key of ARKIT_52) weights[key] = (a[key] ?? 0) * (1 - t) + (b[key] ?? 0) * t
  return weights
}

// Interpolate short detector losses only. Reject large gaps rather than
// stretching an unrelated expression over a missing segment.
export function createFaceTake(raw: (Channels | null)[]): FaceTake {
  const observed = raw.filter(Boolean).length
  const lost = 'Keep one face visible throughout the clip, with the eyes and mouth in frame.'
  if (!observed || observed < raw.length * 0.75) throw new Error(lost)
  const filled: Channels[] = []
  for (let i = 0; i < raw.length; ) {
    if (raw[i]) {
      filled.push(raw[i++]!)
      continue
    }
    const start = i
    while (i < raw.length && !raw[i]) i++
    if (i - start > 6) throw new Error(lost)
    const a = raw[start - 1] ?? raw[i]!,
      b = raw[i] ?? a
    for (let f = start; f < i; f++) filled.push(mix(a, b, (f - start + 1) / (i - start + 1)))
  }
  const frames = filled.map((current, i) => {
    const prev = filled[i - 1] ?? current,
      next = filled[i + 1] ?? current
    const smoothed = mix(current, mix(prev, next, 0.5), 0.25)
    for (const key of ARKIT_52) {
      // A median or low-pass filter easily erases a short blink or lip closure.
      if (key.startsWith('eyeBlink') || key.startsWith('mouth') || key.startsWith('jaw'))
        smoothed[key] = current[key] ?? 0
    }
    return smoothed
  })
  return { frames, duration: frames.length / 20, observed }
}

export function faceAt(take: FaceTake, seconds: number) {
  const time = Math.max(0, Math.min(take.frames.length - 1, seconds * 20))
  return mix(take.frames[Math.floor(time)], take.frames[Math.ceil(time)], time % 1)
}

// Body and face retain their source timing. Trim or hold the facial
// performance at the end of the skeleton clip. Never copy audio or frames.
export function animateFace(root: Object3D, take: FaceTake, body?: AnimationClip) {
  const duration = body?.duration ?? take.duration
  const times = Float32Array.from({ length: Math.ceil(Math.min(duration, take.duration) * 20) + 1 }, (_, i) =>
    Math.min(i / 20, duration)
  )
  const tracks: NumberKeyframeTrack[] = []
  const names = new Set<string>()
  root.traverse((obj) => {
    if (!(obj instanceof Mesh) || !obj.morphTargetDictionary || !obj.morphTargetInfluences) return
    const dict = obj.morphTargetDictionary
    if (!ARKIT_52.some((key) => dict[key] !== undefined)) return
    const target = obj.name + '.morphTargetInfluences'
    const count = obj.morphTargetInfluences.length
    const weights = new Float32Array(count * times.length)
    times.forEach((t, i) => {
      const frame = faceAt(take, t)
      for (const key of ARKIT_52) if (dict[key] !== undefined) weights[i * count + dict[key]] = frame[key]
    })
    tracks.push(new NumberKeyframeTrack(target, times, weights))
    names.add(target)
  })
  if (!names.size) throw new Error('This rig has no compatible facial shapes.')
  return new AnimationClip(body?.name ?? 'Facial performance', duration, [
    ...(body?.tracks ?? []).filter((t) => !names.has(t.name)),
    ...tracks
  ])
}

export function faceSample() {
  return createFaceTake(
    Array.from({ length: 80 }, (_, i) => {
      const t = i / 20,
        pulse = (center: number, width: number) => Math.max(0, 1 - ((t - center) / width) ** 2) ** 2
      const smile = pulse(1.25, 1),
        blink = pulse(0.5, 0.14) + pulse(2.75, 0.14),
        wide = pulse(2.25, 0.58)
      return {
        ...lookWeights(0.82 * (pulse(0.82, 0.7) - pulse(2.04, 0.74))),
        eyeBlinkLeft: blink,
        eyeBlinkRight: blink,
        mouthSmileLeft: smile,
        mouthSmileRight: smile * 0.9,
        cheekSquintLeft: smile * 0.3,
        cheekSquintRight: smile * 0.3,
        browInnerUp: wide * 0.82,
        eyeWideLeft: wide * 0.5,
        eyeWideRight: wide * 0.5,
        jawOpen: wide * 0.64 + 0.24 * pulse(1.18, 0.36),
        mouthPucker: pulse(3.3, 0.5) * 0.85
      }
    })
  )
}

export async function captureFace(file: File, signal: AbortSignal, progress: (message: string) => void) {
  const [{ frames }, { openDetector, openBodyDetector }] = await Promise.all([import('./capture'), import('./detect')])
  const detector = await openDetector(true)
  let body: Awaited<ReturnType<typeof openBodyDetector>> | undefined
  const crop = document.createElement('canvas')
  crop.width = crop.height = 384
  const pen = crop.getContext('2d')!
  const raw: (Channels | null)[] = []
  try {
    await frames(
      file,
      400,
      signal,
      async (source, width, height, index, total) => {
        let result = detector.detect(source)
        // A face can be too small at the detector's input resolution.
        // Retry using a crop centred on the observed nose, scaled by ears.
        if (!result.faceLandmarks.length) {
          body ??= await openBodyDetector()
          signal.throwIfAborted()
          const pose = body.detect(source)
          try {
            if (pose.landmarks.length > 1) throw new Error('Choose a recording of just one person.')
            const p = pose.landmarks[0]
            if (p?.[8] && p[0].visibility > 0.5) {
              const size = Math.min(
                width,
                height,
                Math.max(96, Math.hypot((p[7].x - p[8].x) * width, (p[7].y - p[8].y) * height) * 2.6, height * 0.24)
              )
              const left = Math.min(width - size, Math.max(0, p[0].x * width - size / 2))
              const top = Math.min(height - size, Math.max(0, p[0].y * height - size / 2))
              pen.drawImage(source, left, top, size, size, 0, 0, crop.width, crop.height)
              result = detector.detect(crop)
            }
          } finally {
            pose.close()
          }
        }
        if (result.faceLandmarks.length > 1) throw new Error('Choose a recording of just one person.')
        const scores = result.faceBlendshapes[0]?.categories
        raw.push(
          scores?.length
            ? Object.fromEntries(
                scores
                  .filter((s) => Number.isFinite(s.score))
                  .map((s) => [s.categoryName, Math.min(1, Math.max(0, s.score))])
              )
            : null
        )
        if (index % 4 === 0) {
          progress('Tracking face · ' + (index + 1) + ' / ' + total)
          await new Promise((resolve) => setTimeout(resolve, 0))
        }
      },
      'performance'
    )
    signal.throwIfAborted()
    return createFaceTake(raw)
  } finally {
    body?.close()
    detector.close()
  }
}
