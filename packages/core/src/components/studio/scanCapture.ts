import { BufferAttribute, BufferGeometry, CanvasTexture, MeshStandardMaterial, SRGBColorSpace, Vector3 } from 'three'
import { frames, validateCapture } from './capture'
import { openBodyDetector } from './detect'
import { atlasLayout } from './scanViews'
import { nativeDetail, traceFaces } from './scanPortrait'
import { attachGroom } from './scanHair'
import { traceHair } from './scanHairCapture'
import { detectHands } from './scanHandCapture'
import { rigScan } from './scanRig'
import { freeModel } from '../scene/avatar/modelMemory'
import type { Frame } from './scanSurface'
import type { ScanInput, ScanOutput } from './scan.worker'
import { exportScan } from './exportModel'

type Progress = (status: string) => void
export function scanFiles(files: File[]) {
  const video = files.length === 1 && files[0].type.startsWith('video/')
  if (!video && (files.length < 8 || files.length > 24 || files.some((f) => !f.type.startsWith('image/'))))
    throw new Error('Choose 8–24 numbered photos in turn order or one short video.')
  for (const file of files) validateCapture([file])
  return [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

function reconstruct(input: ScanInput, progress: Progress, signal: AbortSignal) {
  signal.throwIfAborted()
  const worker = new Worker(new URL('./scan.worker.ts', import.meta.url), {
    type: 'module'
  })
  let stop: () => void
  return new Promise<ScanOutput>((resolve, reject) => {
    stop = () => reject(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
    worker.onmessage = ({ data }) => {
      if (data.status) progress(data.status)
      else if (data.error) reject(new Error(data.error))
      else resolve(data)
    }
    worker.onerror = (e) => reject(new Error(e.message || 'Could not run the local surface builder.'))
    worker.postMessage(
      input,
      input.frames.flatMap((view) => [
        view.mask.buffer,
        view.pixels.buffer,
        ...(view.hair ? [view.hair.confidence.buffer] : []),
        ...(view.portrait ? [view.portrait.pixels.buffer] : []),
        ...(view.details?.map((c) => c.pixels.buffer) ?? [])
      ])
    )
  }).finally(() => {
    signal.removeEventListener('abort', stop)
    worker.terminate()
  })
}

export async function scanViews(files: File[], progress: Progress, signal: AbortSignal) {
  const sorted = scanFiles(files)
  const { priorities } = atlasLayout(sorted.length === 1 ? 16 : sorted.length, true)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const views: Frame[] = []
  progress('Opening the local pose model…')
  signal.throwIfAborted()
  const detector = await openBodyDetector()
  try {
    for (const file of sorted) {
      signal.throwIfAborted()
      await frames(
        file,
        16,
        signal,
        async (src, w, h) => {
          signal.throwIfAborted()
          const index = views.length + 1
          progress('Reading view ' + index + ' of ' + (sorted.length === 1 ? 16 : sorted.length) + '…')
          if (w < 260 || h < 420) throw new Error('Use a sharper full-body view with at least 420 pixels in height.')
          const shrink = Math.min(1, 1280 / h, 1152 / w)
          const width = (canvas.width = Math.round((w * shrink) / 16) * 16),
            height = (canvas.height = Math.round(h * shrink))
          if (width < 128 || height < 320)
            throw new Error('Use portrait or square framing with the whole body visible.')
          ctx.drawImage(src, 0, 0, width, height)
          const result = detector.detect(canvas)
          try {
            const matte = result.segmentationMasks?.[0]
            if (result.landmarks.length !== 1 || !matte || matte.width !== width || matte.height !== height)
              throw new Error('View ' + index + ' needs exactly one person, visible from head to toe.')
            const pose = result.landmarks[0].map((p) => ({
              x: p.x * width,
              y: p.y * height,
              z: p.z * width,
              visibility: p.visibility
            }))
            const mask = Uint8Array.from(matte.getAsFloat32Array(), (v) => Number(v > 0.48))
            const pixels = ctx.getImageData(0, 0, width, height).data
            const view: Frame = { width, height, mask, pixels, pose }
            view.details = nativeDetail(view, src, w, h, priorities.includes(index - 1))
            views.push(view)
          } finally {
            result.close()
          }
          await new Promise((resolve) => setTimeout(resolve, 0))
        },
        true
      )
    }
  } finally {
    detector.close()
    canvas.width = canvas.height = 0
  }
  signal.throwIfAborted()
  return views
}

export async function scanCapture(
  files: File[],
  distance: number,
  progress: Progress,
  signal: AbortSignal,
  closeup?: File | File[]
) {
  if (distance === 1.3 && files.some((f) => f.type.startsWith('video/')))
    throw new Error('Choose a regular camera distance for a video.')
  const views = await scanViews(files, progress, signal)
  progress('Matching facial landmarks across views…')
  await traceFaces(views, closeup, signal)
  progress('Measuring hair from each side…')
  await traceHair(views, signal)
  progress('Tracing fingers from multiple angles…')
  const hands = await detectHands(views, signal)
  progress('Reconstructing the surface…')
  const scan = await reconstruct({ frames: views, distance, hands }, progress, signal)
  signal.throwIfAborted()
  progress('Binding the skeleton and clothing…')
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  canvas.width = canvas.height = scan.size
  ctx.putImageData(new ImageData(new Uint8ClampedArray(scan.pixels.buffer as ArrayBuffer), scan.size, scan.size), 0, 0)
  const map = new CanvasTexture(canvas)
  map.flipY = false
  map.colorSpace = SRGBColorSpace
  const dataMap = (pixels: Uint8ClampedArray) => {
    const image = document.createElement('canvas')
    image.width = image.height = scan.finish.side
    image
      .getContext('2d')!
      .putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer), image.width, image.height), 0, 0)
    const texture = new CanvasTexture(image)
    texture.flipY = false
    return texture
  }
  const roughnessMap = dataMap(scan.finish.roughness),
    normalMap = dataMap(scan.finish.normal)
  const material = new MeshStandardMaterial({
    map,
    normalMap,
    roughnessMap,
    metalnessMap: roughnessMap,
    metalness: 0,
    roughness: 1,
    color: 0xe7e7e7,
    emissiveMap: map,
    emissive: 0x777777
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(scan.positions, 3))
  g.setAttribute('normal', new BufferAttribute(scan.normals, 3))
  g.setAttribute('uv', new BufferAttribute(scan.uv, 2))
  g.setAttribute('_splat', new BufferAttribute(scan.splat, 4))
  g.setIndex(new BufferAttribute(scan.indices, 1))
  const root = rigScan(
    g,
    material,
    scan.joints.map(([x, y, z]) => new Vector3(x, y, z)),
    scan.hands,
    scan.fingerTags,
    scan.expression
  )
  try {
    attachGroom(root, scan.hair)
    const blob = await exportScan(
      root,
      views.length,
      scan.facialDepth,
      scan.matches,
      scan.hands.filter((h) => h.length === 21).length,
      scan.locks,
      scan.faceViews,
      !!closeup,
      scan.detailViews,
      scan.viewChecks,
      views.filter((v) => v.portrait?.closeup).length
    )
    signal.throwIfAborted()
    return new File([blob], '360-scan.glb', { type: blob.type })
  } finally {
    freeModel(root)
    g.dispose()
    roughnessMap.image.width = normalMap.image.width = 0
    canvas.width = canvas.height = 0
  }
}
