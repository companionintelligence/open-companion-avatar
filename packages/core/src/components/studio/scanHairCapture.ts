import { openHairDetector } from './detect'
import type { Frame } from './scanSurface'

type HairCrop = NonNullable<Frame['hair']>

// A wide crop includes clothes and more background. Only extend the
// detail crop along a connected, independently detected continuation.
export function extendHair(head: HairCrop, wide: HairCrop) {
  const { width: w, confidence } = wide
  const field = new Uint8Array(w * w)
  const queue = new Uint32Array(w * w)
  let count = 0
  for (let i = 0; i < head.confidence.length; i++) {
    const x = head.x - wide.x + (i % head.width)
    const y = head.y - wide.y + Math.floor(i / head.width)
    const k = y * w + x
    field[k] = head.confidence[i]
    if (field[k] > 182 && confidence[k] > 140 && i > head.width ** 2 * 0.59) queue[count++] = k
  }
  const seen = new Uint8Array(w * w)
  for (let i = 0; i < count; i++) seen[queue[i]] = 1
  let continued = false
  for (let i = 0; i < count; i++) {
    const k = queue[i]
    if (k < w || k >= field.length - w || k % w === 0 || k % w === w - 1) continue
    if (k >= (head.y + head.width - wide.y) * w) continued = true
    if (k >= (head.y + head.width * 0.71 - wide.y) * w) field[k] = Math.max(field[k], confidence[k])
    for (const j of [k - 1, k + 1, k - w, k + w]) {
      if (seen[j] || confidence[j] < 133) continue
      seen[j] = 1
      queue[count++] = j
    }
  }
  return continued ? { ...wide, confidence: field } : head
}

// A tight head crop gives the local hair segmenter enough detail, including
// views where a face detector cannot see the eyes. Retain only that crop's
// probabilities in memory, never an extra copy of the capture.
export async function traceHair(frames: Frame[], signal: AbortSignal) {
  signal.throwIfAborted()
  const detector = await openHairDetector().catch(() => undefined)
  if (!detector) return
  const crop = document.createElement('canvas')
  const ctx = crop.getContext('2d', { willReadFrequently: true })!
  try {
    for (const frame of frames) {
      signal.throwIfAborted()
      const { width, height, pixels, pose } = frame
      const size = 16 * Math.ceil((height * 0.29) / 16)
      const x = Math.round((pose[7].x + pose[8].x - size) * 0.5)
      const y = Math.round(pose[0].y - size * 0.44)
      const image = new ImageData(new Uint8ClampedArray(pixels), width, height)
      const segment = (left: number, side: number) => {
        crop.width = crop.height = side
        ctx.putImageData(image, -left, -y)
        const result = detector.segment(crop)
        try {
          const hair = result.confidenceMasks?.[1]
          if (!hair || hair.width !== side || hair.height !== side) return
          const confidence = Uint8Array.from(hair.getAsFloat32Array(), (v) => Math.round(v * 255))
          return { x: left, y, width: side, confidence }
        } finally {
          result.close()
        }
      }
      const head = segment(x, size)
      if (!head) continue
      frame.hair = head
      let lower = 0
      for (let i = Math.floor(size * size * 0.72); i < head.confidence.length; i++)
        if (head.confidence[i] > 180) lower++
      if (lower > size * size * 0.003) {
        const side = 16 * Math.ceil((height * 0.52) / 16)
        const wide = segment(x + (size - side) / 2, side)
        if (wide) frame.hair = extendHair(head, wide)
      }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  } finally {
    crop.width = crop.height = 0
    detector.close()
  }
}
