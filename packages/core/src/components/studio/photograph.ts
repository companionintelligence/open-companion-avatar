import { balanceLighting } from './lighting'
import { MathUtils } from 'three'
import { detailHeight as h, detailWidth as w, frameOf, type Face, type Likeness } from './design'
import type { Point } from './anchors'
import projections from './headProjections.json'

// The first 468 landmarks of each bundled head, measured once on a frontal orthographic
// rendering with no hair or glasses. Half-mm units, XY from eye level, Z away from camera.
function neutral(face: Face) {
  const rest = projections[face]
  return Array.from({ length: 468 }, (_, i) => ({ x: rest[i * 3] / 2, y: rest[i * 3 + 1] / 2, z: rest[i * 3 + 2] / 2 }))
}

const limit = (v: number, cap: number) => Math.round(MathUtils.clamp(v, -cap, cap) * 10) + 0
const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 })

// Align the interocular axis and normalize the head scale. Depth in a single view is
// estimated. Blend it with the known skull instead of treating it as metric depth.
function register(points: Point[], ref: Point[]) {
  const eyes = (p: Point[]) => mid(mid(p[33], p[133]), mid(p[263], p[362]))
  const src = eyes(points),
    dst = eyes(ref)
  const width = (p: Point[]) => Math.hypot(p[234].x - p[454].x, p[234].y - p[454].y, p[234].z - p[454].z)
  const angle = Math.atan2(points[263].y - points[33].y, points[263].x - points[33].x)
  const c = Math.cos(angle),
    s = Math.sin(angle)
  const yaw = Math.atan2(points[454].z - points[234].z, width(points))
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw)
  const aligned = points.map((p) => {
    const x = (p.x - src.x) * c + (p.y - src.y) * s
    return { x: x * cy + (p.z - src.z) * sy, y: (p.y - src.y) * c - (p.x - src.x) * s, z: (p.z - src.z) * cy - x * sy }
  })
  const scale = (0.62 * width(ref)) / width(aligned) + (0.38 * (ref[152].y - dst.y)) / aligned[152].y
  // Remove the mouth opening from the fit so it remains available for speech.
  const open = MathUtils.clamp((aligned[14].y - aligned[13].y) * scale - 1, 0, 22)
  return ref.flatMap((anchor, i) => {
    const p = aligned[i]
    const lip = Math.exp(-((anchor.x / 28) ** 2 + ((anchor.y - ref[13].y) / 26) ** 2))
    const jaw = lip * MathUtils.smoothstep(anchor.y, ref[13].y - 3, ref[13].y + 3)
    return [
      limit((p.x * scale + dst.x - anchor.x) * 0.94, 14),
      limit((p.y * scale + dst.y - anchor.y - open * jaw) * 0.91, 14),
      limit((p.z * scale + dst.z - anchor.z) * 0.51, 10)
    ]
  })
}

// A moving least-distance interpolation over the neutral surface. Apply the same
// field to both eyelids, eyes, teeth and spectacles before the manual sliders.
export function portraitShape(face: Face, offsets: number[]) {
  const ref = neutral(face)
  const eye = frameOf(face).eyes
  return (positions: Float32Array) => {
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i] * 1000,
        y = (eye - positions[i + 1]) * 1000,
        z = positions[i + 2]
      if (y < -78 || y > 137 || z < 0.008) continue
      let dx = 0,
        dy = 0,
        dz = 0,
        total = 0
      const detail = Math.abs(x) < 52 && y < 90 && y > -25
      const radius = detail ? 8 : 14
      for (let j = 0; j < ref.length; j++) {
        const d = (x - ref[j].x) ** 2 + (y - ref[j].y) ** 2
        if (d > radius * radius * 12) continue
        const weight = Math.exp(-d / (radius * radius))
        total += weight
        dx += weight * offsets[j * 3]
        dy += weight * offsets[j * 3 + 1]
        dz += weight * offsets[j * 3 + 2]
      }
      if (total < 0.0001) continue
      const taper =
        MathUtils.smoothstep(z, 0.008, 0.086) *
        (1 - MathUtils.smoothstep(Math.abs(x), 72, 94)) *
        MathUtils.smoothstep(y, -78, -47) *
        (1 - MathUtils.smoothstep(y, 108, 137))
      const amount = (taper * 0.0001) / Math.max(total, 0.18)
      positions[i] += amount * dx
      // The stylized heads have wide eye openings. Bring the lids toward the eye line
      // on both surfaces while retaining the original blink and gaze controls.
      const lid = Math.exp(-(((Math.abs(x) - 32) / 20) ** 2 + (y / 13) ** 2)) * MathUtils.smoothstep(z, 0.07, 0.105)
      positions[i + 1] -= amount * dy - lid * y * 0.00022
      positions[i + 2] -= amount * dz
    }
  }
}

async function compress(pixels: Uint8Array<ArrayBuffer>) {
  const compressed = await new Response(
    new Blob([pixels]).stream().pipeThrough(new CompressionStream('deflate'))
  ).arrayBuffer()
  const bytes = new Uint8Array(compressed)
  let encoded = ''
  for (let i = 0; i < bytes.length; i += 16384) encoded += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return btoa(encoded)
}

// Only fixed-size numeric data reaches the renderer. No original image metadata,
// arbitrary image URL, external decoder or unbounded decompression on design import.
export async function expandPortrait(encoded: string) {
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
  const pixels = new Uint8Array(w * h * 4)
  let offset = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.length > pixels.length) throw new Error('Invalid portrait size.')
      pixels.set(value, offset)
      offset += value.length
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  if (offset !== pixels.length) throw new Error('Incomplete portrait.')
  return pixels
}

function alignedMap(face: Face, points: Point[], image: ImageData, edges: readonly { start: number }[], tone: string) {
  const ref = neutral(face)
  const offsets = register(points, ref)
  // Extend the upper contour into the forehead. Only the original 468 points drive
  // deformation. Use these extra triangles for skin transfer up to the hairline.
  const outline = [162, 21, 54, 103, 67, 109, 10, 338, 297, 332, 284, 251, 389]
  const triangles = [...edges]
  const scale = (points[454].x - points[234].x) / (ref[454].x - ref[234].x)
  points = points.slice(0, 468)
  for (const [n, i] of outline.entries()) {
    const t = Math.abs(n - 6) / 6
    const dx = (n - 6) * 0.92,
      dy = -24 + 16 * t * t
    const j = ref.length
    ref.push({ x: ref[i].x + dx, y: ref[i].y + dy, z: ref[i].z })
    points.push({ x: points[i].x + dx * scale, y: points[i].y + dy * scale, z: points[i].z })
    if (n) for (const start of [outline[n - 1], i, j, j, j - 1, outline[n - 1]]) triangles.push({ start })
  }
  const dest = ref.map((p) => ({ x: ((p.x + 80) * w) / 160 - 0.5, y: ((p.y + 80) * h) / 200 - 0.5 }))
  // Normalize once, so future edits to skin tone survive reassembly, save and export.
  const base = [178, 128, 106]
  const skin = base.map((_, i) => Math.max(24, parseInt(tone.slice(1 + 2 * i, 3 + 2 * i), 16)))
  const pixels = new Uint8ClampedArray(w * h * 4)
  const sample = (x: number, y: number, k: number) => {
    const u = MathUtils.clamp(x, 0, image.width - 1.01),
      v = MathUtils.clamp(y, 0, image.height - 1.01)
    const base = (Math.floor(v) * image.width + Math.floor(u)) * 4 + k
    const a = (i: number) => MathUtils.lerp(image.data[i], image.data[i + 4], u % 1)
    return MathUtils.lerp(a(base), a(base + image.width * 4), v % 1)
  }
  // Transfer the observed skin triangle by triangle into the neutral coordinate system.
  // The tessellation has open eye and oral cavities. Their contents never get painted on.
  for (let i = 0; i < triangles.length; i += 3) {
    const ai = triangles[i].start,
      bi = triangles[i + 1].start,
      ci = triangles[i + 2].start
    const a = dest[ai],
      b = dest[bi],
      c = dest[ci]
    const det = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y)
    if (Math.abs(det) < 1e-6) continue
    const left = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x))),
      right = Math.min(w - 1, Math.max(a.x, b.x, c.x))
    const top = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y))),
      bottom = Math.min(h - 1, Math.max(a.y, b.y, c.y))
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) {
        const l = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / det
        const m = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / det
        const n = 1 - l - m
        if (l < -0.00001 || m < -0.00001 || n < -0.00001) continue
        const u = l * points[ai].x + m * points[bi].x + n * points[ci].x
        const v = l * points[ai].y + m * points[bi].y + n * points[ci].y
        const index = (y * w + x) * 4
        if (
          i >= edges.length &&
          (u < 0 || u >= image.width || v < 0 || v >= image.height || Math.abs(sample(u, v, 0) / skin[0] - 1) > 0.52)
        )
          continue
        for (let k = 0; k < 3; k++) pixels[index + k] = base[k] * Math.pow(sample(u, v, k) / skin[k], 0.8)
        pixels[index + 3] = 255
      }
  }
  // Feather only the periphery. Keep eyelashes, lip borders and eyebrow hairs sharp.
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = (y * w + x) * 4 + 3
      if (pixels[p]) pixels[p] = Math.min(255, pixels[p - 4] + 12, pixels[p - w * 4] + 12)
    }
  for (let y = h - 2; y > 0; y--)
    for (let x = w - 2; x > 0; x--) {
      const p = (y * w + x) * 4 + 3
      if (!pixels[p]) continue
      pixels[p] = Math.min(pixels[p], pixels[p + 4] + 12, pixels[p + w * 4] + 12)
      const dy = (y * 200) / h - 80
      if (Math.abs(x - w * 0.5) < w * 0.3 && dy > -15 && dy < 86) pixels[p] = Math.min(255, pixels[p] * 4)
    }
  return { offsets, pixels }
}

export type Angle = { points: Point[]; image: ImageData; yaw: number; quality: number }

export async function reconstruct(
  face: Face,
  points: Point[],
  image: ImageData,
  edges: readonly { start: number }[],
  tone: string,
  others: Angle[] = []
): Promise<Likeness> {
  const { offsets, pixels } = alignedMap(face, points, image, edges, tone)
  if (others.length) {
    const sums = Float32Array.from(offsets)
    let count = 1
    const weights = new Float32Array(w * h).fill(1)
    const primary = Math.hypot(points[234].x - points[454].x, points[234].y - points[454].y)
    for (const view of others) {
      const other = alignedMap(face, view.points, view.image, edges, tone)
      const precision = Math.min(1, view.quality / primary)
      const trust = 0.68 * precision
      for (let i = 0; i < sums.length; i++) sums[i] += other.offsets[i] * trust
      count += trust
      // Neutral coordinates give pixel correspondence. Favor the cheek facing
      // the camera and retain the sharpest frontal view at eyes and lips.
      for (let j = 0; j < weights.length; j++) {
        const i = j * 4
        if (pixels[i + 3] === 0 || other.pixels[i + 3] === 0) continue
        const side = ((j % w) / w) * 2 - 1
        const facing = MathUtils.clamp(-side * view.yaw * 3.5, 0, 1)
        const blend = ((0.13 + 1.95 * facing * facing) * precision * other.pixels[i + 3]) / 255
        for (let k = 0; k < 3; k++)
          pixels[i + k] = MathUtils.lerp(pixels[i + k], other.pixels[i + k], blend / (weights[j] + blend))
        weights[j] += blend
      }
    }
    for (let i = 0; i < offsets.length; i++) offsets[i] = Math.round(sums[i] / count) + 0
  }
  balanceLighting(pixels, w, h)
  return {
    offsets,
    ...(others.length ? { views: others.length + 1 } : {}),
    pixels: await compress(new Uint8Array(pixels.buffer)),
    chin: 0,
    eyeSize: 0,
    noseWidth: 0,
    mouthWidth: 0,
    lipHeight: 0,
    mouthLevel: 0,
    browLevel: 0
  }
}
