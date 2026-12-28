import type { FaceLandmarker } from '@mediapipe/tasks-vision'
import { openBodyDetector, openDetector, segmentHair } from './detect'
import { measureBody, combineBody, type Measurement } from './bodyFit'
import type { BodyView, Design, HairView } from './design'
import { captureFabric } from './fabricCapture'
import { fitFace } from './likeness'
import type { Angle } from './photograph'

const isVideo = (f: File) => /^video\/(mp4|webm|quicktime)$/.test(f.type)
export function validateCapture(files: File[]) {
  const videos = files.filter(isVideo)
  if (videos.length > 1 || files.length > 12 || !files.length)
    throw new Error('Choose up to 12 files, including at most one video.')
  for (const f of files) {
    if (isVideo(f)) {
      if (f.size > 80 * 1024 * 1024) throw new Error('Choose a video up to 80 MB.')
    } else if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size > 12 * 1024 * 1024)
      throw new Error('Choose JPEG, PNG or WebP photos up to 12 MB each, or one MP4, WebM or MOV.')
  }
  return videos.length ? Math.min(16, 25 - files.length) : 0
}

function ready(video: HTMLVideoElement, event: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer)
      video.removeEventListener(event, done)
      video.removeEventListener('error', failed)
      signal.removeEventListener('abort', failed)
    }
    const done = () => {
      finish()
      resolve()
    }
    const failed = () => {
      finish()
      reject(new Error('Could not read this video. Try an MP4 or WebM supported by your browser.'))
    }
    const timer = setTimeout(failed, 12000)
    video.addEventListener(event, done)
    video.addEventListener('error', failed)
    signal.addEventListener('abort', failed)
  })
}

// Seek just past the rounded millisecond timestamp. A seek on the wrong
// side of a boundary returns the previous frame on low-frame-rate WebM.
export const turnTime = (i: number, n: number, duration: number) => (i === 0 ? 0 : (duration * i) / n + 0.003)

export async function frames(
  file: File,
  count: number,
  signal: AbortSignal,
  consume: (
    src: HTMLVideoElement | ImageBitmap,
    width: number,
    height: number,
    index: number,
    total: number
  ) => Promise<void>,
  fullTurn: boolean | 'performance' = false
) {
  signal.throwIfAborted()
  const performance = fullTurn === 'performance'
  if (performance && (!isVideo(file) || file.size > 80 * 1024 * 1024))
    throw new Error('Choose an MP4, WebM or MOV up to 80 MB.')
  if (!isVideo(file)) {
    const bitmap = await createImageBitmap(file).catch(() => {
      throw new Error('Could not open this photo.')
    })
    try {
      await consume(bitmap, bitmap.width, bitmap.height, 0, 1)
    } finally {
      bitmap.close()
    }
    return
  }
  const video = document.createElement('video')
  video.preload = 'auto'
  video.playsInline = true
  video.muted = true
  const url = URL.createObjectURL(file)
  try {
    const opened = ready(video, 'loadeddata', signal)
    video.src = url
    await opened
    // MediaRecorder WebMs often omit duration. Ask the local decoder for
    // the final timestamp, then seek back before sampling the first frame.
    if (video.duration === Infinity) {
      const end = ready(video, 'seeked', signal)
      video.currentTime = 1e6
      await end
      const start = ready(video, 'seeked', signal)
      video.currentTime = 0
      await start
    }
    if (!(video.duration > 0.1 && video.duration <= 20))
      throw new Error('Choose a video up to 20 seconds with a known duration.')
    if (performance && (video.duration < 1 || Math.round(video.duration * 20) > count))
      throw new Error('Choose a video from 1 to ' + count / 20 + ' seconds.')
    if (fullTurn === true && video.duration < 3) throw new Error('Use a steady turn of at least 3 seconds.')
    const n = performance
      ? Math.round(video.duration * 20)
      : fullTurn
        ? count
        : Math.min(count, Math.max(2, Math.ceil(video.duration * 3)))
    for (let i = 0; i < n; i++) {
      signal.throwIfAborted()
      if (i > 0) {
        const pending = ready(video, 'seeked', signal)
        video.currentTime = performance
          ? i / 20 + 0.003
          : fullTurn
            ? turnTime(i, n, video.duration)
            : ((video.duration - 0.05) * i) / (n - 1)
        await pending
      }
      await consume(video, video.videoWidth, video.videoHeight, i, n)
    }
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

type View = Angle & { result?: Design }
export async function fitCapture(
  files: File[],
  design: Design,
  detailed = true,
  progress: (message: string) => void = () => {},
  signal = new AbortController().signal
) {
  const samples = validateCapture(files)
  const collectAngles = detailed && (samples > 0 || files.length > 1)
  progress('Opening local models…')
  const face = await openDetector().catch(() => {
    throw new Error('Could not open the local face model. Check your installation.')
  })
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const poseCanvas = document.createElement('canvas')
  const poseCtx = poseCanvas.getContext('2d', { willReadFrequently: true })!
  let pose: Awaited<ReturnType<typeof openBodyDetector>> | undefined
  const bodies: Measurement[] = []
  const fabrics = new Map<BodyView, { quality: number; map: string }>()
  const heads = new Map<HairView, { quality: number; image: ImageData }>()
  let primary: View | undefined
  const views = new Map<number, View[]>()
  let index = 0
  let fail = 'No face found. Include a well-lit portrait from the front.'
  const inspect = (detector: FaceLandmarker, resolution = 1) => {
    const faces = detector.detect(canvas).faceLandmarks
    if (faces.length > 1) throw new Error('Use photos or video of just one person.')
    const landmarks = faces[0]
    if (!landmarks?.[473]) return
    const points = landmarks.map((p) => ({ x: p.x * canvas.width, y: p.y * canvas.height, z: p.z * canvas.width }))
    const left = points[234],
      right = points[454]
    const width = Math.hypot(right.x - left.x, right.y - left.y)
    const yaw = Math.atan2(right.z - left.z, width)
    if (Math.abs(yaw) > 0.88 || width < 60) return
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const view: View = { points, image, yaw, quality: width * resolution }
    try {
      view.result = fitFace(design, landmarks, image)
    } catch (e) {
      if (e instanceof Error) fail = e.message
    }
    const score = (v: View) => v.quality / (1 + 5 * Math.abs(v.yaw))
    if (view.result && (!primary || score(view) > score(primary))) primary = view
    const bin = Math.round(yaw / 0.31)
    const candidates = [...(views.get(bin) ?? []), view].sort((a, b) => b.quality - a.quality)
    views.set(bin, candidates.slice(0, 2))
    return view
  }
  try {
    try {
      pose = await openBodyDetector().catch(() => undefined)
      const hairTools = collectAngles && pose ? await import('./photoHair') : undefined
      const consume = async (src: HTMLVideoElement | ImageBitmap, width: number, height: number) => {
        signal.throwIfAborted()
        progress('Checking view ' + ++index + ' on this device…')
        await new Promise((resolve) => setTimeout(resolve, 0))
        signal.throwIfAborted()
        const draw = (x: number, y: number, w: number, h: number, scale: number) => {
          canvas.width = Math.max(1, Math.round(w * scale))
          canvas.height = Math.max(1, Math.round(h * scale))
          ctx.drawImage(src, x, y, w, h, 0, 0, canvas.width, canvas.height)
        }
        draw(
          0,
          0,
          width,
          height,
          Math.min(1, (detailed ? (src instanceof HTMLVideoElement ? 1536 : 2048) : 1024) / Math.max(width, height))
        )
        const full = inspect(face)
        if (!pose) return
        const factor = Math.min(1, 1024 / Math.max(width, height))
        // MediaPipe's float mask reader aborts on padded rows. Align the width before inference.
        poseCanvas.width = Math.max(16, Math.round((width * factor) / 16) * 16)
        poseCanvas.height = Math.max(1, Math.round(height * factor))
        poseCtx.drawImage(src, 0, 0, poseCanvas.width, poseCanvas.height)
        const result = pose.detect(poseCanvas)
        try {
          if (result.landmarks.length > 1) throw new Error('Use photos or video of just one person.')
          let body = result.landmarks[0]
          const mask = result.segmentationMasks?.[0]
          if (!body || !mask) return
          const image = poseCtx.getImageData(0, 0, poseCanvas.width, poseCanvas.height)
          let pixels = mask.getAsFloat32Array()
          let measured = measureBody(image, body, pixels)
          if (!measured) return
          if (!full?.result && measured.view === 'front') {
            // Small faces in a full-length shot can be missed on the first pass.
            const size = Math.min(width, height * 0.28)
            draw(
              Math.max(0, Math.min(width - size, body[0].x * width - size * 0.5)),
              Math.max(0, body[0].y * height - size * 0.58),
              size,
              size,
              Math.min(2, 700 / size)
            )
            const small = inspect(face, Math.min(1, Math.max(0.5, size / 700)))
            // When a rear view is mistaken for another front, the pose model
            // often places a nose on the nape. Recheck the shoulder and hip
            // ordering at a wider field of view. Missing a face is insufficient.
            if (!small && !full && collectAngles) {
              pixels = pixels.slice()
              const w = Math.round(width * factor),
                h = image.height
              poseCanvas.width = Math.max(16, Math.round((w * 1.25) / 16) * 16)
              poseCtx.drawImage(src, (poseCanvas.width - w) / 2, 0, w, h)
              const wide = pose.detect(poseCanvas)
              try {
                if (wide.landmarks.length > 1) throw new Error('Use photos or video of just one person.')
                const p = wide.landmarks[0]
                if (p && p[11].x < p[12].x && p[23].x < p[24].x) {
                  // Keep the finer original mask and landmark positions.
                  // Swap the paired labels, including ears and fingertips.
                  const rear = body.slice()
                  for (const i of [1, 2, 3, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31]) {
                    const j = i + (i <= 3 ? 3 : 1)
                    rear[i] = body[j]
                    rear[j] = body[i]
                  }
                  const check = measureBody(image, rear, pixels)
                  if (check?.view === 'back') {
                    measured = check
                    body = rear
                  }
                }
              } finally {
                wide.close()
              }
            }
          }
          bodies.push(measured)
          const { view, quality } = measured
          if (collectAngles && quality > (fabrics.get(view)?.quality ?? 0)) {
            // Project now. The mask is only valid until result.close().
            const map = captureFabric(image, body, pixels, measured)
            if (map) fabrics.set(view, { quality, map })
          }
          if (hairTools && view !== 'front') {
            const region = hairTools.hairRegion(view, body, measured.height / image.height, width, height)
            if (region) {
              const score = quality * region.confidence * Math.min(1, region.size / hairTools.hairCropSize)
              if (score > (heads.get(view)?.quality ?? 0)) {
                const { x, y, size } = region
                const n = hairTools.hairCropSize
                draw(x, y, size, size, n / size)
                const head = ctx.getImageData(0, 0, n, n)
                // Apply the body mask before releasing it. Only hold one
                // small local crop per angle until the hair pass.
                for (let row = 0; row < n; row++) {
                  const v = Math.floor(((y + ((row + 0.5) * size) / n) * image.height) / height)
                  for (let col = 0; col < n; col++) {
                    const u = Math.floor(((x + ((col + 0.5) * size) / n) * image.width) / width)
                    if (u >= 0 && u < image.width && pixels[v * image.width + u] > 0.55) continue
                    const dest = (row * n + col) * 4
                    head.data.fill(0, dest, dest + 4)
                  }
                }
                heads.set(view, { quality: score, image: head })
              }
            }
          }
        } finally {
          result.close()
        }
      }
      for (const file of files) {
        signal.throwIfAborted()
        await frames(file, samples, signal, consume)
      }
    } finally {
      face.close()
      pose?.close()
      poseCanvas.width = poseCanvas.height = 0
    }
    signal.throwIfAborted()
    const best = primary as View | undefined
    if (!best?.result) throw new Error(fail)
    const result = best.result
    const ranked = [...views.values()].map((bin) => bin.filter((v) => v !== best && v.quality > best.quality * 0.22))
    const others = [0, 1]
      .flatMap((i) =>
        ranked
          .map((bin) => bin[i])
          .filter(Boolean)
          .sort((a, b) => b.quality - a.quality)
      )
      .slice(0, 4)
    if (detailed) {
      progress('Combining face detail…')
      const [{ reconstruct }, { FaceLandmarker }, { captureHair, captureHairView }] = await Promise.all([
        import('./photograph'),
        import('@mediapipe/tasks-vision'),
        import('./photoHair')
      ])
      const fit = await reconstruct(
        result.face,
        best.points,
        best.image,
        FaceLandmarker.FACE_LANDMARKS_TESSELATION,
        result.tone!,
        others
      )
      signal.throwIfAborted()
      canvas.width = best.image.width
      canvas.height = best.image.height
      ctx.putImageData(best.image, 0, 0)
      const mask = await segmentHair(canvas).catch(() => undefined)
      const hair = mask && captureHair(best.image, best.points, mask)
      if (hair) {
        fit.hairMap = hair.map
        result.hair = 'photo'
        result.hairColor = hair.color
        for (const [view, { image }] of heads) {
          signal.throwIfAborted()
          progress('Matching hair from the ' + view + '…')
          canvas.width = image.width
          canvas.height = image.height
          ctx.putImageData(image, 0, 0)
          // A transparent pixel arrives at the RGB segmenter as black,
          // merging dark hair into the background. Keep the source alpha
          // intact for captureHairView and matte only the detector input.
          ctx.save()
          ctx.globalCompositeOperation = 'destination-over'
          ctx.fillStyle = '#aaa'
          ctx.fillRect(0, 0, image.width, image.height)
          ctx.restore()
          const mask = await segmentHair(canvas).catch(() => undefined)
          const map = mask && captureHairView(image, mask, view)
          if (map) (fit.hairViews ??= {})[view] = map
        }
      }
      Object.assign(result, { fit, width: 0, jaw: 0, spacing: 0, nose: 0 })
    }
    const combined = combineBody(bodies)
    if (combined) {
      if (fabrics.size >= 2 && fabrics.has('front')) {
        combined.body.fabricMaps = Object.fromEntries([...fabrics].map(([view, sample]) => [view, sample.map]))
      }
      result.fit!.body = combined.body
      result.top = combined.top
      result.bottom = combined.bottom ?? result.bottom
      result.shoes = combined.shoes ?? result.shoes
      result.build = 0
    }
    signal.throwIfAborted()
    return result
  } finally {
    canvas.width = canvas.height = 0
    views.clear()
    heads.clear()
  }
}
