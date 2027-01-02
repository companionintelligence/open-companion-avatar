import { matte, type Photo } from '../src/human'
import { hostFile } from './hostFile'

type WorldJoint = { x: number; y: number; z: number; visibility?: number }
type Detection = {
  worldLandmarks?: WorldJoint[][]
  landmarks: NonNullable<Photo['points']>[]
  segmentationMasks?: {
    width: number
    height: number
    getAsFloat32Array: () => Float32Array
  }[]
}
type Detector = {
  detect: (canvas: HTMLCanvasElement, cb: (result: Detection) => void) => void
  close: () => void
}
let detector: Promise<Detector> | undefined
export const installed = () => !!document.getElementById('pose-data')
type Face = {
  detect: (canvas: HTMLCanvasElement) => {
    faceLandmarks: NonNullable<Photo['face']>[]
    faceBlendshapes?: { categories: { categoryName: string; score: number }[] }[]
    facialTransformationMatrixes?: { data: number[] }[]
  }
}
let landmarks: Promise<Face | undefined> | undefined

export async function detect(kind: 'face', details?: boolean): Promise<Face | undefined>
export async function detect(kind: 'task'): Promise<Detector>
export async function detect(
  kind: 'task' | 'face',
  details = false,
): Promise<Detector | Face | undefined> {
  const data = JSON.parse(document.getElementById('pose-data')!.textContent!)
  if (!data[kind]) return
  async function expand(field: string, type: string) {
    if (data[field].file) return new Blob([await hostFile(data[field].file)], { type })
    const chars = atob(data[field]),
      compressed = Uint8Array.from(chars, (c) => c.charCodeAt(0))
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))
    return new Blob([await new Response(stream).arrayBuffer()], { type })
  }
  const urls: string[] = []
  async function url(field: string, type: string) {
    const u = URL.createObjectURL(await expand(field, type))
    urls.push(u)
    return u
  }
  try {
    const { PoseLandmarker, FaceLandmarker } = await import(await url('script', 'text/javascript'))
    const runtime = kind === 'face' ? FaceLandmarker : PoseLandmarker
    return await runtime.createFromOptions(
      {
        wasmLoaderPath: await url('loader', 'text/javascript'),
        wasmBinaryPath: await url('wasm', 'application/wasm'),
      },
      {
        baseOptions: {
          modelAssetBuffer: new Uint8Array(
            await (await expand(kind, 'application/octet-stream')).arrayBuffer(),
          ),
          delegate: 'CPU',
        },
        runningMode: 'IMAGE',
        ...(kind === 'face'
          ? {
              numFaces: details ? 2 : 1,
              minFaceDetectionConfidence: 0.4,
              outputFaceBlendshapes: details,
              outputFacialTransformationMatrixes: details,
            }
          : {
              numPoses: 2,
              outputSegmentationMasks: true,
              minPoseDetectionConfidence: 0.3,
            }),
      },
    )
  } finally {
    for (const u of urls) URL.revokeObjectURL(u)
  }
}

// Crop before running the face model. A whole-body frame can make the
// face too small to detect reliably, even when the source has enough detail.
async function measureFace(photo: Photo) {
  if (!installed()) return
  const detector = await (landmarks ??= detect('face'))
  if (!detector) return
  const { width, height } = photo.pixels
  const nose = photo.points?.[0]
  const size = Math.round(height * (nose ? 0.207 : 0.34))
  const left = Math.round((nose?.x ?? 0.5) * width - size / 2)
  const top = Math.round((nose?.y ?? 0.148) * height - size / 2)
  const crop = document.createElement('canvas')
  crop.width = crop.height = size
  crop.getContext('2d')!.putImageData(photo.pixels, -left, -top)
  const scaled = document.createElement('canvas')
  scaled.width = scaled.height = 512
  scaled.getContext('2d')!.drawImage(crop, 0, 0, 512, 512)
  const points = detector.detect(scaled).faceLandmarks[0]
  if (points?.length >= 468) {
    photo.face = points.map(({ x, y, z }) => ({
      x: (x * size + left) / width,
      y: (y * size + top) / height,
      z: ((z ?? 0) * size) / width,
    }))
  }
}

export async function photos(
  files: File[],
  mode: string,
  status: (msg: string) => void,
  onWorld?: (points: WorldJoint[]) => void,
) {
  if (!files.length) throw Error('Choose a photo set or a video first.')
  const movie = files.length === 1 && files[0].type.startsWith('video/')
  if (!movie && (files.length > 24 || (files.length > 1 && files.length < 4)))
    throw Error('Choose a front photo or 4–24 numbered photos.')
  const count = movie ? 12 : files.length
  const target = count <= 4 ? 1600 : count <= 16 ? 1190 : 910
  const result: Photo[] = []
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const model =
    mode === 'auto'
      ? await (detector ??= detect('task').catch((err) => {
          detector = undefined
          console.error(err)
          throw Error('Could not start the local detector. Try the plain backdrop option.')
        }))
      : undefined
  async function sample(source: CanvasImageSource, w: number, h: number) {
    const index = result.length + 1
    status('Reading view ' + index + ' of ' + count + '…')
    await new Promise((r) => setTimeout(r, 0))
    const limit = index === 1 ? 2560 : target
    const k = Math.min(1, limit / h, Math.floor(limit * 1.12) / w)
    // The WASM segmenter expects a SIMD-aligned row stride in its mask buffer.
    canvas.width = model ? Math.round((w * k) / 16) * 16 : Math.floor(w * k)
    canvas.height = Math.floor(h * k)
    if (canvas.width < 60 || canvas.height < 96)
      throw Error('The subject is too small. Try a portrait orientation.')
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
    if (!model) {
      result.push({ pixels, alpha: matte(pixels) })
      return
    }
    let item: Photo | undefined
    try {
      model.detect(canvas, (d) => {
        const mask = d.segmentationMasks?.[0]
        if (
          !mask ||
          d.landmarks.length !== 1 ||
          mask.width !== canvas.width ||
          mask.height !== canvas.height
        )
          return
        if (d.worldLandmarks?.[0]) onWorld?.(d.worldLandmarks[0])
        const values = mask.getAsFloat32Array(),
          alpha = new Uint8Array(values.length)
        for (let i = 0; i < values.length; i++)
          alpha[i] = Math.round(Math.min(255, 255 * values[i]))
        item = {
          pixels,
          alpha,
          points: d.landmarks[0].map(({ x, y }) => ({ x, y })),
        }
      })
    } catch {
      detector = undefined
      throw Error(
        'Could not segment view ' + index + '. Try a plain backdrop or use a transparent cutout.',
      )
    }
    if (!item)
      throw Error('View ' + index + ' needs one visible person. Check framing or choose cutouts.')
    result.push(item)
  }
  if (movie) {
    const video = document.createElement('video')
    const url = URL.createObjectURL(files[0])
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    const wait = (type: string) =>
      new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(fail, 20000)
        function clear() {
          clearTimeout(timeout)
          video.removeEventListener(type, done)
          video.removeEventListener('error', fail)
        }
        function done() {
          clear()
          resolve()
        }
        function fail() {
          clear()
          reject(Error('Cannot read this video. Try a local WebM or MP4.'))
        }
        video.addEventListener(type, done)
        video.addEventListener('error', fail)
      })
    try {
      const loaded = wait('loadeddata')
      video.src = url
      await loaded
      if (!Number.isFinite(video.duration) || video.duration < 1 || video.duration > 40)
        throw Error('Use a 1–40 second clip showing one complete turn.')
      for (let i = 0; i < count; i++) {
        if (i) {
          const ready = wait('seeked')
          video.currentTime = (video.duration * i) / count
          await ready
        }
        await sample(video, video.videoWidth, video.videoHeight)
      }
    } finally {
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
    }
  } else {
    for (const f of files.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))) {
      if (!/^image\/(jpeg|png|webp)$/i.test(f.type) || f.size > 32 * 1024 * 1024)
        throw Error('Each photo must be JPEG, PNG or WebP, up to 32 MB.')
      const picture = await createImageBitmap(f)
      try {
        await sample(picture, picture.width, picture.height)
      } finally {
        picture.close()
      }
    }
  }
  status('Fitting facial features…')
  // Missing landmarks are a supported case for plain cutouts.
  await measureFace(result[0]).catch(() => {
    landmarks = undefined
  })
  return result
}
