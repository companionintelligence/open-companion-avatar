import { frames, validateCapture } from './capture'
import { openDetector } from './detect'
import type { DepthPoint } from './scanFace'
import type { Frame } from './scanSurface'

export type Portrait = {
  pixels: Uint8ClampedArray
  size: number
  left: number
  top: number
  scale: number
  closeup: boolean
}

// Use a local similarity fit, so a photo with different distance, roll or
// head proportions still maps eyes, nostrils and lip corners individually.
export function portraitWarp(target: DepthPoint[], source: DepthPoint[]) {
  const r2 = Math.max(1, ((target[234].x - target[454].x) * 0.046) ** 2)
  return (x: number, y: number) => {
    let sum = 0,
      x0 = 0,
      y0 = 0,
      x1 = 0,
      y1 = 0,
      dot = 0,
      cross = 0,
      variance = 0
    for (let i = 0; i < 468; i++) {
      const dx = target[i].x - x,
        dy = target[i].y - y
      const dd = dx * dx + dy * dy
      const w = 1 / (dd + r2) ** 2
      sum += w
      x0 += dx * w
      y0 += dy * w
      x1 += source[i].x * w
      y1 += source[i].y * w
      dot += (dx * source[i].x + dy * source[i].y) * w
      cross += (dx * source[i].y - dy * source[i].x) * w
      variance += dd * w
    }
    const denom = Math.max(1e-12, variance - (x0 * x0 + y0 * y0) / sum)
    const a = (dot - (x0 * x1 + y0 * y1) / sum) / denom
    const b = (cross - (x0 * y1 - y0 * x1) / sum) / denom
    return [(x1 - a * x0 + b * y0) / sum, (y1 - b * x0 - a * y0) / sum]
  }
}

function patch(frame: Frame) {
  const side = Math.ceil((frame.height * 0.305) / 16) * 16
  const left = Math.round((frame.pose[7].x + frame.pose[8].x - side) / 2)
  const top = Math.round(frame.pose[0].y - side * 0.5)
  return { side, left, top }
}

// Keep only three small crops from a high resolution frame. Their coordinates
// refer to the same resized image as the matte and the landmark measurements.
export function nativeDetail(
  frame: Frame,
  src: HTMLVideoElement | ImageBitmap,
  w: number,
  h: number,
  primary: boolean
) {
  if (Math.min(w / frame.width, h / frame.height) < 1.12) return
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const crop = (cx: number, cy: number, span: number, limit: number) => {
    const side = Math.ceil(span),
      left = Math.round(cx - side / 2),
      top = Math.round(cy - side / 2)
    const size = Math.min(limit, Math.ceil((side * w) / frame.width / 16) * 16)
    canvas.width = canvas.height = size
    ctx.drawImage(
      src,
      (left * w) / frame.width,
      (top * h) / frame.height,
      (side * w) / frame.width,
      (side * h) / frame.height,
      0,
      0,
      size,
      size
    )
    const pixels = ctx.getImageData(0, 0, size, size).data
    return { pixels, left, top, scale: size / side, size, closeup: false }
  }
  const { pose, height } = frame
  const head = crop((pose[7].x + pose[8].x) / 2, pose[0].y - height * 0.013, height * 0.211, primary ? 672 : 448)
  const hands = [0, 1].map((side) => {
    const wrist = pose[15 + side],
      elbow = pose[13 + side]
    const dx = wrist.x - elbow.x,
      dy = wrist.y - elbow.y
    const reach = (height * 0.038) / Math.max(height * 0.05, Math.hypot(dx, dy))
    return crop(wrist.x + dx * reach, wrist.y + dy * reach, height * 0.154, 256)
  })
  canvas.width = canvas.height = 0
  return [head, ...hands]
}

// Estimate yaw in the rolled face's local frame. A translation and a
// uniform change of image scale leave this angle unchanged.
function yaw(face: DepthPoint[]) {
  const a = face[234],
    b = face[454]
  return Math.atan2(b.z - a.z, Math.hypot(b.x - a.x, b.y - a.y))
}

export function matchCloseups(views: Frame[], references: DepthPoint[][]) {
  const angles = references.map(yaw)
  const front = angles.reduce((j, v, i) => (Math.abs(v) < Math.abs(angles[j]) ? i : j), 0)
  const source = references[front]
  const span = source[454].x - source[234].x
  if (!views[0].face || Math.abs(angles[front]) > 0.34 || Math.abs((source[1].x - source[234].x) / span - 0.5) > 0.17)
    throw new Error('Include a face close-up looking straight ahead and a clear front view at the start of the turn.')
  const used = new Set<number>()
  return angles.map((angle, i) => {
    if (i === front) return 0
    const side = Math.sign(angle)
    if (Math.abs(angle) < 0.25 || used.has(side))
      throw new Error('Use one front photo and a different angle on each side. Turn about 30–45° for each close-up.')
    used.add(side)
    let best = -1,
      error = 0.35
    for (let j = 1; j < views.length; j++) {
      const face = views[j].face
      if (!face) continue
      const target = yaw(face)
      const cost = Math.abs(angle - target)
      if (side * target > 0.12 && cost < error) {
        best = j
        error = cost
      }
    }
    if (best < 0)
      throw new Error(
        'No matching angle in the turn for close-up ' + (i + 1) + '. Use a shallower turn with both eyes visible.'
      )
    return best
  })
}

// High-resolution image sampling is restricted to the skin inside the
// landmark oval. Never use an unrestricted rectangle of a second photo.
type Reference = {
  source: DepthPoint[]
  width: number
  height: number
  input: Uint8ClampedArray
}

async function readPortrait(file: File, detector: Awaited<ReturnType<typeof openDetector>>, signal: AbortSignal) {
  let reference: Reference | undefined
  if (!file.type.startsWith('image/')) throw new Error('Choose images for the face close-ups.')
  validateCapture([file])
  await frames(file, 1, signal, async (src, w, h) => {
    const canvas = document.createElement('canvas')
    const ratio = Math.min(1, 2048 / Math.max(w, h))
    const width = (canvas.width = Math.max(16, Math.ceil((w * ratio) / 16) * 16)),
      height = (canvas.height = Math.max(1, Math.round(h * ratio)))
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(src, 0, 0, width, height)
    const faces = detector.detect(canvas).faceLandmarks
    const source = faces[0]?.map((p) => ({
      x: p.x * width,
      y: p.y * height,
      z: p.z * width
    }))
    const span = source?.[454]?.x - source?.[234]?.x
    if (faces.length !== 1 || !source?.[467] || span < 130 || Math.abs(yaw(source)) > 1.02)
      throw new Error('Choose a sharper close-up with one person, both eyes and chin visible.')
    reference = {
      source,
      width,
      height,
      input: ctx.getImageData(0, 0, width, height).data
    }
    canvas.width = canvas.height = 0
  })
  if (!reference) throw new Error('Could not read the face close-up.')
  return reference
}

// Estimate an exposure field at low resolution. A single global offset
// leaves one cheek in shadow if the phone moves relative to the lights.
// The smoothed residual preserves the high-frequency close-up texture.
export function balancePortrait(frame: Pick<Frame, 'height' | 'width' | 'pixels'>, patch: Portrait) {
  const { size, pixels, top, scale } = patch
  const side = 20,
    grid = new Float32Array(side * side * 4),
    blurred = grid.slice()
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = 4 * (y * size + x)
      if (!pixels[i + 3]) continue
      const u = Math.floor(patch.left + (x + 0.5) / scale)
      const v = Math.floor(top + (y + 0.5) / scale)
      if (u < 0 || v < 0 || u >= frame.width || v >= frame.height) continue
      const a = 4 * (v * frame.width + u)
      const k = 4 * (Math.floor((y * side) / size) * side + Math.floor((x * side) / size))
      const w = pixels[i + 3] / 255
      for (let c = 0; c < 3; c++) grid[k + c] += w * Math.max(-64, Math.min(64, frame.pixels[a + c] - pixels[i + c]))
      grid[k + 3] += w
    }
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const index = 4 * (y * side + x)
      for (let v = Math.max(0, y - 2); v <= Math.min(side - 1, y + 2); v++) {
        for (let u = Math.max(0, x - 2); u <= Math.min(side - 1, x + 2); u++) {
          const weight = Math.exp(-((v - y) ** 2 + (u - x) ** 2) / 2)
          for (let k = 0; k < 4; k++) blurred[index + k] += weight * grid[4 * (v * side + u) + k]
        }
      }
      for (let k = index; k < index + 3; k++)
        blurred[k] = Math.max(-40, Math.min(40, blurred[k] / Math.max(1, blurred[index + 3])))
    }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = 4 * (y * size + x)
      if (!pixels[i + 3]) continue
      const u = Math.max(0, Math.min(side - 1.001, ((x + 0.5) * side) / size - 0.5))
      const v = Math.max(0, Math.min(side - 1.001, ((y + 0.5) * side) / size - 0.5))
      const a = u - Math.floor(u),
        b = v - Math.floor(v)
      const j = 4 * (Math.floor(v) * side + Math.floor(u))
      for (let c = 0; c < 3; c++) {
        const p = j + c,
          q = p + 4 * side
        pixels[i + c] +=
          (1 - b) * ((1 - a) * blurred[p] + a * blurred[p + 4]) + b * ((1 - a) * blurred[q] + a * blurred[q + 4])
      }
    }
}

async function addPortrait(frame: Frame, { source, width, height, input }: Reference) {
  const target = frame.face!
  const { FaceLandmarker } = await import('@mediapipe/tasks-vision')
  const oval = FaceLandmarker.FACE_LANDMARKS_FACE_OVAL
  const x0 = Math.min(...oval.map((e) => target[e.start].x)),
    x1 = Math.max(...oval.map((e) => target[e.start].x))
  const y0 = Math.min(...oval.map((e) => target[e.start].y)),
    y1 = Math.max(...oval.map((e) => target[e.start].y))
  const size = 640,
    scale = (size - 20) / Math.max(x1 - x0, y1 - y0)
  const left = (x0 + x1 - size / scale) / 2,
    top = (y0 + y1 - size / scale) / 2
  const warp = portraitWarp(target, source)
  // Interpolate the smooth warp on a fine grid rather than running
  // hundreds of landmark calculations per output pixel.
  const step = 5,
    stride = size / step + 1
  const grid = Array.from({ length: stride * stride }, (_, i) =>
    warp(left + ((i % stride) * step + 0.5) / scale, top + (Math.floor(i / stride) * step + 0.5) / scale)
  )
  const pixels = new Uint8ClampedArray(size * size * 4)
  let coverage = 0
  for (let y = 0; y < size; y++) {
    const v = top + (y + 0.5) / scale
    let lo = Infinity,
      hi = -Infinity
    for (const edge of oval) {
      const p = target[edge.start],
        q = target[edge.end]
      if (p.y < v === q.y < v) continue
      const u = p.x + ((q.x - p.x) * (v - p.y)) / (q.y - p.y)
      lo = Math.min(lo, u)
      hi = Math.max(hi, u)
    }
    for (let x = 0; x < size; x++) {
      const u = left + (x + 0.5) / scale
      const margin = Math.min(u - lo, hi - u, v - y0, y1 - v)
      if (margin <= 0 || u < 0 || v < 0 || u >= frame.width || v >= frame.height) continue
      const j = Math.floor(y / step) * stride + Math.floor(x / step),
        a = (x % step) / step,
        b = (y % step) / step
      const map = (k: number) =>
        (1 - b) * ((1 - a) * grid[j][k] + a * grid[j + 1][k]) +
        b * ((1 - a) * grid[j + stride][k] + a * grid[j + stride + 1][k])
      const px = map(0) - 0.5,
        py = map(1) - 0.5
      if (px < 0 || py < 0 || px >= width - 1 || py >= height - 1) continue
      const i = 4 * (y * size + x),
        ix = Math.floor(px),
        iy = Math.floor(py)
      const k = 4 * (iy * width + ix),
        dx = px - ix,
        dy = py - iy
      const ref = 4 * (Math.floor(v) * frame.width + Math.floor(u))
      if (!frame.mask[ref / 4]) continue
      for (let c = 0; c < 3; c++) {
        const l = k + c,
          m = l + 4 * width
        pixels[i + c] =
          (1 - dy) * ((1 - dx) * input[l] + dx * input[l + 4]) + dy * ((1 - dx) * input[m] + dx * input[m + 4])
      }
      coverage++
      pixels[i + 3] = 255 * Math.min(1, (margin * scale) / 65)
    }
  }
  if (coverage < size * size * 0.19)
    throw new Error('The close-up could not be aligned. Check framing and try a neutral expression.')
  frame.portrait = { pixels, size, left, top, scale, closeup: true }
  balancePortrait(frame, frame.portrait)
}

export async function traceFaces(views: Frame[], closeup: File | File[] | undefined, signal: AbortSignal) {
  const detector = await openDetector().catch(() => undefined)
  if (!detector) {
    if (closeup) throw new Error('The local face detector is unavailable. Check the local model files.')
    return
  }
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  try {
    for (const [i, frame] of views.entries()) {
      if (Math.min(i, views.length - i) > Math.ceil(views.length * 0.22)) continue
      signal.throwIfAborted()
      const { width, height, pixels } = frame
      const { side, left, top } = patch(frame)
      const detail = frame.details?.[0]
      canvas.width = canvas.height = detail?.size ?? side
      if (detail) ctx.putImageData(new ImageData(new Uint8ClampedArray(detail.pixels), detail.size, detail.size), 0, 0)
      else ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), -left, -top)
      const detected = detector.detect(canvas).faceLandmarks
      if (detected.length === 1 && detected[0].length >= 468)
        frame.face = detected[0].slice(0, 478).map((p) => ({
          x: p.x * (detail ? detail.size / detail.scale : side) + (detail?.left ?? left),
          y: p.y * (detail ? detail.size / detail.scale : side) + (detail?.top ?? top),
          z: p.z * (detail ? detail.size / detail.scale : side)
        }))
    }
    if (closeup) {
      const files = Array.isArray(closeup) ? closeup : [closeup]
      if (files.length < 1 || files.length > 3) throw new Error('Use 1–3 face close-ups.')
      const refs: Reference[] = []
      for (const f of files) refs.push(await readPortrait(f, detector, signal))
      const matches = matchCloseups(
        views,
        refs.map((r) => r.source)
      )
      for (const [i, index] of matches.entries()) {
        signal.throwIfAborted()
        await addPortrait(views[index], refs[i])
      }
    }
  } finally {
    detector.close()
    canvas.width = canvas.height = 0
  }
}
