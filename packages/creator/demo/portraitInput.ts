import { estimateIris } from '../src/portraitIris'
import { Scene } from 'three'
import { detect, installed } from './photographs'
import type { Recipe } from '../src/recipes'
import { humanForm, portraitPoints } from '../src/realBody'
import { deformFace } from '../src/faceShape'
import { fitFace, reprojection, type Observation } from '../src/portraitSolve'
import { bakePortrait } from '../src/portraitBake'

let local: ReturnType<typeof start> | undefined
async function start() {
  if (!installed()) throw Error('This build needs the offline vision pack for face fitting.')
  const model = await detect('face', true)
  if (!model) throw Error('This build is missing the local face landmark model.')
  return model
}
export function faceReader() {
  return (local ??= start().catch((e) => {
    local = undefined
    throw e
  }))
}
export type FaceObservation = Observation & { image: ImageData }
type Detection = ReturnType<Awaited<ReturnType<typeof start>>['detect']>
export const channels = (d: Detection) =>
  Object.fromEntries(
    (d.faceBlendshapes?.[0]?.categories ?? []).map((c) => [c.categoryName, c.score]),
  )
export function fromReference(src: string) {
  const bytes = Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), (x) => x.charCodeAt(0))
  return new File([bytes], 'portrait', { type: src.slice(5, src.indexOf(';')) })
}
export function expressionStrength(scores: Record<string, number>) {
  return Math.min(
    1,
    Math.max(
      scores.jawOpen ?? 0,
      (scores.mouthSmileLeft + scores.mouthSmileRight || 0) * 0.45,
      (scores.eyeBlinkLeft + scores.eyeBlinkRight || 0) * 0.5,
    ),
  )
}

// A speaker can hold the jaw almost closed while stretching, pursing or
// rolling the lips. Prefer a relaxed frame for the identity pass. Cap this
// extra penalty so a consistently high channel cannot disqualify a clip.
// Keep the camera and the held-out metric independent of frame ranking.
export function posePenalty(scores: Record<string, number>) {
  return Math.max(
    expressionStrength(scores),
    0.66 *
      Math.max(
        scores.mouthPucker ?? 0,
        scores.mouthFunnel ?? 0,
        scores.mouthRollLower ?? 0,
        scores.mouthRollUpper ?? 0,
        scores.mouthStretchLeft ?? 0,
        scores.mouthStretchRight ?? 0,
        scores.eyeBlinkLeft ?? 0,
        scores.eyeBlinkRight ?? 0,
      ),
  )
}

export async function readFace(file: File, signal?: AbortSignal): Promise<FaceObservation> {
  signal?.throwIfAborted()
  // Dragging a file from Finder can yield an empty or generic MIME type.
  const type =
    !file.type || file.type === 'application/octet-stream'
      ? 'image/' + file.name.split('.').at(-1)
      : file.type
  if (!/^image\/(jpe?g|png|webp|hei[cf])$/i.test(type) || file.size > 32 * 1024 ** 2)
    throw Error('Choose JPEG, PNG, WebP or browser-supported HEIC/HEIF photos up to 32 MiB each.')
  if (!file.size) throw Error('The photo is empty. Choose another copy.')
  const image = new Image()
  const url = URL.createObjectURL(file)
  // Use the native image loader for EXIF orientation and optional HEIC support.
  // Draw directly from it, without allocating a full-sized intermediate bitmap.
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(fail, 20000)
      function cleanup() {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        image.onload = image.onerror = null
      }
      function abort() {
        cleanup()
        reject(signal?.reason)
      }
      function fail() {
        cleanup()
        reject(
          Error(
            /hei[cf]$/i.test(type)
              ? 'Cannot open this HEIC/HEIF here. On Mac, open it in Preview and use File → Export → JPEG.'
              : 'Cannot read this photo. Try exporting a fresh JPEG or PNG.',
          ),
        )
      }
      image.onload = () => {
        cleanup()
        resolve()
      }
      image.onerror = fail
      signal?.addEventListener('abort', abort, { once: true })
      image.src = url
    })
    return await readFaceFrame(image, signal)
  } finally {
    image.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}

export async function readFaceFrame(
  frame: HTMLImageElement | HTMLVideoElement,
  signal?: AbortSignal,
): Promise<FaceObservation> {
  signal?.throwIfAborted()
  const w = 'videoWidth' in frame ? frame.videoWidth : frame.naturalWidth,
    h = 'videoHeight' in frame ? frame.videoHeight : frame.naturalHeight
  if (!w || !h) throw Error('No image data. Try another photo or frame.')
  if (w * h > 64_000_000 || Math.max(w, h) > 16384)
    throw Error('Crop the photo to 64 megapixels or less, with sides up to 16,384 pixels.')
  const model = await faceReader()
  signal?.throwIfAborted()
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  if (!ctx) throw Error('Could not allocate the face canvas. Try a smaller photo.')
  function region(x: number, y: number, cw: number, ch: number, limit: number) {
    const k = Math.min(1, limit / Math.max(cw, ch))
    canvas.width = Math.max(1, Math.round(cw * k))
    canvas.height = Math.max(1, Math.round(ch * k))
    ctx.fillStyle = '#bbb'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(frame, x, y, cw, ch, 0, 0, canvas.width, canvas.height)
    const detection = model.detect(canvas)
    if (detection.faceLandmarks.length > 1) throw Error('Multiple faces. Use one person per photo.')
    return detection
  }
  try {
    // Detect at multiple scales to preserve original pixels in distant or
    // full-body portraits. Only the bounded crop enters the texture bake.
    const d = Math.min(w, h)
    const boxes = [
      [0, 0, w, h],
      [(w - d * 0.64) * 0.5, 0, d * 0.64, d * 0.64],
      [(w - d * 0.45) * 0.5, (h - d * 0.45) * 0.42, d * 0.45, d * 0.45],
    ]
    for (const [x, y, cw, ch] of boxes) {
      const wide = region(x, y, cw, ch, 960)
      const points = wide.faceLandmarks[0]
      if (!points) continue
      const px = points.map((p) => x + p.x * cw),
        py = points.map((p) => y + p.y * ch)
      const lx = Math.min(...px),
        rx = Math.max(...px),
        top = Math.min(...py),
        bottom = Math.max(...py)
      const side = Math.max(rx - lx, bottom - top) * 1.48
      if (side < 145) throw Error('Face too small. Move closer to the camera.')
      const left = Math.max(0, (lx + rx - side) * 0.5),
        t = Math.max(0, (top + bottom - side) * 0.5)
      const detail = region(left, t, Math.min(w - left, side), Math.min(h - t, side), 1392)
      const landmarks = detail.faceLandmarks[0]
      if (!landmarks || landmarks.length < 468) continue
      const expression = expressionStrength(channels(detail))
      const { width, height } = canvas
      return { landmarks, width, height, expression, image: ctx.getImageData(0, 0, width, height) }
    }
    throw Error('No clear face found.')
  } finally {
    canvas.width = canvas.height = 1
  }
}

export type Evidence = {
  index: number
  angle?: number
  count: number
  reason: string
  before?: number
  after?: number
}
async function pause(status: (s: string) => void, msg: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  status(msg)
  await new Promise((resolve) => setTimeout(resolve, 12))
  signal?.throwIfAborted()
}

export async function fitPortrait(
  source: Recipe,
  files: File[],
  status: (s: string) => void,
  signal?: AbortSignal,
) {
  if (!source.portrait || !files.length || files.length > 6)
    throw Error('Select up to six photos and a fitted human.')
  const observations: FaceObservation[] = [],
    ids: number[] = []
  const evidence: Evidence[] = files.map((_, i) => ({ index: i, count: 0, reason: '' }))
  signal?.throwIfAborted()
  await faceReader()
  for (const [i, f] of files.entries()) {
    await pause(status, 'Locating the face  ·  ' + (i + 1) + ' / ' + files.length, signal)
    try {
      observations.push(await readFace(f, signal))
      ids.push(i)
    } catch (e) {
      signal?.throwIfAborted()
      evidence[i].reason = e instanceof Error ? e.message : 'Cannot read image.'
    }
  }
  if (!observations.length)
    throw Error(evidence.map((e) => e.index + 1 + ' · ' + e.reason).join('  '))
  return solvePortrait(source, observations, ids, evidence, status, signal)
}

// ids maps each usable crop back to its original photo or video sample.
export async function solvePortrait(
  source: Recipe,
  observations: FaceObservation[],
  ids: number[],
  evidence: Evidence[],
  status: (s: string) => void,
  signal?: AbortSignal,
) {
  if (!source.portrait || !observations.length || observations.length !== ids.length)
    throw Error('Select a fitted human and at least one usable face.')
  await pause(status, 'Aligning cameras and fitting a shared neutral face…', signal)
  const recipe = structuredClone(source),
    p = recipe.portrait!
  delete p.identity
  const { offsets, projections, reports, proportions } = fitFace(recipe, observations)
  if (!proportions) throw Error('Could not fit portrait dimensions.')
  for (const report of reports) {
    const id = ids[report.index]
    evidence[id] = { ...report, index: id, count: 0 }
  }
  const views = projections.map(({ index, direction }) => ({ ...observations[index], direction }))
  await pause(status, 'Blending visible skin and matching exposure…', signal)
  // Bake the unposed skin surface without instantiating the garment, hair,
  // or the expensive facial animation buffers.
  const form = humanForm(new Scene(), recipe, proportions)
  deformFace(form.points, offsets)
  const { geometry } = form.body()
  try {
    const skin = bakePortrait(
      geometry,
      views,
      (i, x, y, z) => projections[i].project(x, y, z),
      (counts) => {
        for (const [i, n] of counts.entries()) evidence[ids[projections[i].index]].count = n
      },
    )
    p.identity = { version: 2, offsets, skin, views: views.length, proportions }
    // Apply cosmetics explicitly after fitting. Retaining the template lip
    // pigment and foundation would double tint the captured complexion.
    recipe.iris = estimateIris(views) ?? recipe.iris
    recipe.glasses = false
    recipe.skin = '#ffffff'
    for (const key of [
      'lipstick',
      'blush',
      'shadow',
      'freckles',
      'eyeliner',
      'facialHair',
    ] as const)
      delete recipe[key]
    return { recipe, evidence }
  } finally {
    geometry.dispose()
    form.skeleton.dispose()
  }
}

// Test a separately acquired view. Neither its landmarks nor its image
// participate in fitting, texture projection or view selection.
export async function evaluateHoldout(source: Recipe, fitted: Recipe, file: File) {
  const target = await readFace(file)
  return {
    base: reprojection(portraitPoints(source), target),
    fitted: reprojection(portraitPoints(fitted), target),
  }
}
