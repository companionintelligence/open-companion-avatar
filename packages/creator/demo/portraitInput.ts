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
    (d.faceBlendshapes?.[0].categories ?? []).map((c) => [c.categoryName, c.score]),
  )
export function fromReference(src: string) {
  const bytes = Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), (x) => x.charCodeAt(0))
  return new File([bytes], 'portrait', { type: src.slice(5, src.indexOf(';')) })
}
export async function readFace(file: File): Promise<FaceObservation> {
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size > 32 * 1024 ** 2)
    throw Error('Choose JPEG, PNG or WebP photos up to 32 MiB each.')
  const model = await faceReader()
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const w = bitmap.width,
    h = bitmap.height
  function region(x: number, y: number, cw: number, ch: number, limit: number) {
    const k = Math.min(1, limit / Math.max(cw, ch))
    canvas.width = Math.max(1, Math.round(cw * k))
    canvas.height = Math.max(1, Math.round(ch * k))
    ctx.fillStyle = '#bbb'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, x, y, cw, ch, 0, 0, canvas.width, canvas.height)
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
      const scores = channels(detail)
      const expression = Math.min(
        1,
        Math.max(
          scores.jawOpen ?? 0,
          (scores.mouthSmileLeft + scores.mouthSmileRight || 0) * 0.45,
          (scores.eyeBlinkLeft + scores.eyeBlinkRight || 0) * 0.5,
        ),
      )
      const { width, height } = canvas
      return { landmarks, width, height, expression, image: ctx.getImageData(0, 0, width, height) }
    }
    throw Error('No clear face found.')
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 1
  }
}

type Evidence = {
  index: number
  angle?: number
  count: number
  reason: string
  before?: number
  after?: number
}
export async function fitPortrait(
  source: Recipe,
  files: File[],
  status: (s: string) => void,
  signal?: AbortSignal,
) {
  if (!source.portrait || !files.length || files.length > 6)
    throw Error('Select up to six photos and a fitted human.')
  const recipe = structuredClone(source),
    p = recipe.portrait!
  delete p.identity
  const observations: FaceObservation[] = [],
    ids: number[] = []
  const evidence: Evidence[] = files.map((_, i) => ({ index: i, count: 0, reason: '' }))
  const pause = async (msg: string) => {
    status(msg)
    await new Promise((resolve) => setTimeout(resolve, 12))
    signal?.throwIfAborted()
  }
  await faceReader()
  for (const [i, f] of files.entries()) {
    await pause('Locating the face  ·  ' + (i + 1) + ' / ' + files.length)
    try {
      observations.push(await readFace(f))
      ids.push(i)
    } catch (e) {
      evidence[i].reason = e instanceof Error ? e.message : 'Cannot read image.'
    }
  }
  if (!observations.length)
    throw Error(evidence.map((e) => e.index + 1 + ' · ' + e.reason).join('  '))
  await pause('Aligning cameras and fitting a shared neutral face…')
  const points = portraitPoints(recipe)
  const { offsets, projections, reports } = fitFace(points, observations)
  for (const report of reports) {
    const id = ids[report.index]
    evidence[id] = { ...report, index: id, count: 0 }
  }
  const views = projections.map(({ index, direction }) => ({ ...observations[index], direction }))
  await pause('Blending visible skin and matching exposure…')
  // Bake the unposed skin surface without instantiating the garment, hair,
  // or the expensive facial animation buffers.
  const form = humanForm(new Scene(), recipe)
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
    p.identity = { version: 1, offsets, skin, views: views.length }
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
