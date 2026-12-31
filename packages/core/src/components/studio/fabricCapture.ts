import { MathUtils } from 'three'
import { fabricWidth as w, fabricHeight as h, torsoSections, legSections } from './design'
import type { Measurement } from './bodyFit'

export const legStart = 180
export const shoeStart = 384
export const armWidth = 24
const { clamp, lerp } = MathUtils
type Point = { x: number; y: number; visibility?: number }

export function decodeMap(data: string): Uint8Array {
  const pixels = atob(data)
  const bytes = new Uint8Array(pixels.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = pixels.charCodeAt(i)
  return bytes
}

// Each map is in camera order within a panel. Anatomical left gets the
// first panel for paired limbs, regardless of which way the person faces.
// RGB zero means unobserved. Store no background or source file metadata.
export function captureFabric(image: ImageData, points: Point[], mask: Float32Array, scan: Measurement) {
  const { data, width, height } = image
  const p = points.map((a) => ({ x: a.x * width, y: a.y * height, visibility: a.visibility ?? 1 }))
  const size = scan.height
  // In profile the foreground contains a hand in front of the thigh.
  // Mask the full wrist-to-fingers region before projecting either garment.
  const hands = [0, 1].flatMap((side) => {
    const wrist = p[15 + side]
    if (wrist.visibility < 0.35) return []
    return [17, 19, 21].flatMap((j) => {
      const finger = p[j + side]
      if (!finger || finger.visibility < 0.35) return []
      const dx = finger.x - wrist.x,
        dy = finger.y - wrist.y
      const length2 = dx * dx + dy * dy
      if (length2 < 1 || length2 > (size * 0.145) ** 2) return []
      return [{ wrist, dx, dy, length2 }]
    })
  })
  const output = new Uint8Array(w * h * 3)
  let covered = 0
  function copy(x: number, y: number, pixel: number) {
    const u = Math.floor(x),
      v = Math.floor(y)
    if (u < 0 || u + 1 >= width || v < 0 || v + 1 >= height) return
    const i = v * width + u
    // Require the entire bilinear footprint to be inside the segmentation.
    if (!(mask[i] > 0.82 && mask[i + 1] > 0.82 && mask[i + width] > 0.82 && mask[i + width + 1] > 0.82)) return
    for (const hand of hands) {
      const dx = x - hand.wrist.x,
        dy = y - hand.wrist.y
      const t = clamp((dx * hand.dx + dy * hand.dy) / hand.length2, 0, 1.24)
      if ((dx - t * hand.dx) ** 2 + (dy - t * hand.dy) ** 2 < (size * 0.036) ** 2) return
    }
    const dest = pixel * 3
    for (let k = 0; k < 3; k++) {
      const j = i * 4 + k,
        l = j + width * 4
      output[dest + k] = Math.round(lerp(lerp(data[j], data[j + 4], x - u), lerp(data[l], data[l + 4], x - u), y - v))
    }
    if (output[dest] + output[dest + 1] + output[dest + 2] === 0) output.fill(1, dest, dest + 3)
    covered++
  }
  function span(t: number, leg: boolean) {
    const samples = leg ? legSections : torsoSections
    const index = clamp((t - samples[0]) / (samples[1] - samples[0]), 0, samples.length - 1)
    const a = Math.floor(index) + (leg ? torsoSections.length : 0)
    const b = Math.ceil(index) + (leg ? torsoSections.length : 0)
    const fallback = leg ? lerp(scan.side ? 0.116 : 0.096, 0.05, t) : scan.waist
    return size * lerp(scan.sections[a] || fallback, scan.sections[b] || fallback, index % 1)
  }
  // Locate the nearest silhouette centre, allowing a pose landmark to fall
  // off-centre (especially in profile). Reject the centre of merged limbs.
  function centre(x: number, y: number, diameter: number) {
    if (x < 0 || x >= width || y < 0 || y >= height) return x
    const row = Math.floor(y) * width
    let l = Math.floor(x),
      r = l
    if (!(mask[row + l] > 0.8)) return x
    while (l > 0 && mask[row + l - 1] > 0.65 && x - l < diameter) l--
    while (r + 1 < width && mask[row + r + 1] > 0.65 && r - x < diameter) r++
    return r - l < 1.24 * diameter ? (l + r) / 2 : x
  }
  const limbs = scan.view === 'left' ? [0] : scan.view === 'right' ? [1] : [0, 1]
  // When a sleeve crosses the body, omit the occluded strip from the
  // shirt map. It will be sampled separately in the sleeve panel.
  const occluders = limbs.flatMap((i) => [11 + i, 13 + i].map((j) => [p[j], p[j + 2]]))
  for (let row = 0; row < legStart; row++) {
    const t = (row + 0.5) / legStart
    const x = lerp(p[11].x + p[12].x, p[23].x + p[24].x, t) / 2
    const y = lerp(p[11].y + p[12].y, p[23].y + p[24].y, t) / 2
    const width = span(t, false)
    const cx = centre(x, y, width)
    const strips: number[] = []
    for (const [a, b] of occluders) {
      if (a.visibility < 0.4 || b.visibility < 0.4 || y < Math.min(a.y, b.y) || y >= Math.max(a.y, b.y)) continue
      strips.push(lerp(a.x, b.x, (y - a.y) / (b.y - a.y)))
    }
    for (let col = armWidth; col < w - armWidth; col++) {
      const u = cx + width * ((col + 0.5 - armWidth) / (w - 2 * armWidth) - 0.5)
      if (strips.some((arm) => Math.abs(u - arm) < 0.027 * size)) continue
      copy(u, y, row * w + col)
    }
  }
  // Trace each limb through its own joints. Keep the cross section
  // perpendicular to the limb even when the elbows or knees are bent.
  function limb(i: number, arm: boolean) {
    const first = arm ? 0 : legStart,
      last = arm ? legStart : shoeStart
    const count = arm ? armWidth : w / 2
    const start = i === 0 ? 0 : w - count
    for (let row = first; row < last; row++) {
      const t = (row - first + 0.5) / (last - first)
      const joint = (arm ? 11 : 23) + i + (t < 0.5 ? 0 : 2)
      const a = p[joint],
        b = p[joint + 2]
      if (a.visibility < 0.4 || b.visibility < 0.4) continue
      const dx = b.x - a.x,
        dy = b.y - a.y
      const length = Math.hypot(dx, dy)
      if (length < size * 0.06) continue
      const x = lerp(a.x, b.x, (t * 2) % 1),
        y = lerp(a.y, b.y, (t * 2) % 1)
      const diameter = arm ? size * lerp(0.068, 0.036, t) : span(t, true)
      const cx = arm ? x : centre(x, y, diameter)
      for (let col = 0; col < count; col++) {
        const s = ((((col + 0.5) / count - 0.5) * diameter) / length) * (dy < 0 ? -1 : 1)
        copy(cx + dy * s, y - dx * s, row * w + start + col)
      }
    }
  }
  for (const i of limbs) {
    limb(i, true)
    limb(i, false)
    const ankle = p[27 + i],
      heel = p[29 + i],
      toe = p[31 + i]
    if (ankle.visibility < 0.4 || Math.max(heel.visibility, toe.visibility) < 0.4) continue
    const base = Math.max(heel.y, toe.y) + size * 0.011
    if (base < ankle.y || base - ankle.y > size * 0.16) continue
    const diameter = Math.max(0.063 * size, Math.abs(heel.x - toe.x) + 0.036 * size)
    for (let row = shoeStart; row < h; row++) {
      const t = (row - shoeStart + 0.5) / (h - shoeStart)
      const cx = lerp(ankle.x, (heel.x + toe.x) / 2, Math.min(1, t * 2))
      const y = lerp(ankle.y, base, t)
      for (let col = 0; col < w / 2; col++) {
        const x = cx + ((col + 0.5) / (w / 2) - 0.5) * diameter
        copy(x, y, row * w + (i * w) / 2 + col)
      }
    }
  }
  if (covered < w * h * 0.12) return
  let raw = ''
  for (let i = 0; i < output.length; i += 16384) raw += String.fromCharCode(...output.subarray(i, i + 16384))
  return btoa(raw)
}
