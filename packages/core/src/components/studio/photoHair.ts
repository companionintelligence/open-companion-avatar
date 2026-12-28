import {
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  Float32BufferAttribute,
  MathUtils,
  MeshStandardMaterial,
  SkinnedMesh,
  SRGBColorSpace,
  Uint16BufferAttribute
} from 'three'
import {
  crownWidth as w,
  crownHeight as h,
  frameOf,
  hairViewWidth as vw,
  hairViewHeight as vh,
  type Face,
  type HairView,
  type Likeness
} from './design'
import type { Point } from './anchors'

function encode(pixels: Uint8ClampedArray, mean: number) {
  const gain = 172 / Math.max(mean, 8)
  for (let i = 0; i < pixels.length; i += 2) pixels[i] *= gain
  let raw = ''
  for (let i = 0; i < pixels.length; i += 16384) raw += String.fromCharCode(...pixels.subarray(i, i + 16384))
  return btoa(raw)
}

// Masked luminance + opacity, two samples per mm. Only the upper hair region is
// transferable. Long styles continue to use a complete, editable catalog mesh.
export function captureHair(image: ImageData, points: Point[], mask: Float32Array) {
  const a = points[468],
    b = points[473]
  const roll = Math.atan2(b.y - a.y, b.x - a.x)
  const cx = (points[234].x + points[454].x) / 2,
    cy = (a.y + b.y) / 2
  const scale = Math.hypot(points[454].x - points[234].x, points[454].y - points[234].y) / 148
  const c = scale * Math.cos(roll),
    s = scale * Math.sin(roll)
  const at = (x: number, y: number) => {
    const u = Math.round(cx + x * c - y * s),
      v = Math.round(cy + y * c + x * s)
    return u >= 0 && v >= 0 && u < image.width && v < image.height ? v * image.width + u : -1
  }
  let long = 0
  for (const side of [-1, 1]) for (let i = 71; i < 111; i++) if (mask[at(side * i, 65)] > 0.65) long++
  if (long > 15) return
  const pixels = new Uint8ClampedArray(w * h * 2)
  const sums = [0, 0, 0]
  let count = 0
  for (let v = 0; v < h; v++)
    for (let u = 0; u < w; u++) {
      const x = u * 0.5 - 100,
        y = v * 0.5 - 135
      const index = at(x, y)
      if (index < 0 || mask[index] < 0.38 || (Math.abs(x) < 56 && y > -22)) continue
      const alpha = MathUtils.smoothstep(mask[index], 0.38, 0.82)
      const i = (v * w + u) * 2
      const [r, g, b] = image.data.subarray(index * 4, index * 4 + 3)
      pixels[i] = r * 0.3 + g * 0.59 + b * 0.11
      pixels[i + 1] = alpha * 255
      if (alpha > 0.9 && y < -35 && Math.abs(x) < 65) {
        sums[0] += r
        sums[1] += g
        sums[2] += b
        count++
      }
    }
  if (count < 3400) return
  const mean = (sums[0] * 0.3 + sums[1] * 0.59 + sums[2] * 0.11) / count
  const color =
    '#' +
    sums
      .map((v) =>
        Math.round(MathUtils.clamp((v / count) * 1.52, 12, 255))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  return { map: encode(pixels, mean), color }
}

// The working crop is in approximate mm from eye height. Ear landmarks
// anchor it when a face mesh cannot be found on the far side of a turn.
export const hairCropSize = 384
const middle = hairCropSize / 2
const viewTop = 144
export function hairRegion(
  view: HairView,
  p: (Point & { visibility?: number })[],
  fraction: number,
  width: number,
  height: number
) {
  const pixels = fraction * height
  if (pixels < 400) return
  const a = p[7],
    b = p[8]
  const ear = view === 'left' ? a : b
  const back = view === 'back'
  const confidence = back ? Math.min(a.visibility ?? 0, b.visibility ?? 0) : (ear.visibility ?? 0)
  const cx = (back ? (a.x + b.x) * 0.5 : ear.x) * width
  const cy = (back ? (a.y + b.y) * 0.5 : ear.y) * height
  const neck = ((p[11].y + p[12].y) * 0.5 * height - cy) / pixels
  if (confidence < 0.42 || neck < 0.055 || neck > 0.235) return
  if (back) {
    const span = ((b.x - a.x) * width) / pixels
    if (span < 0.04 || span > 0.16 || Math.abs(a.y - b.y) > fraction * 0.045) return
  } else {
    const nose = (p[0].x * width - cx) / pixels
    if (Math.abs(nose) > 0.135 || (view === 'left' ? nose > 0.01 : nose < -0.01)) return
  }
  const scale = pixels / 1520
  const x = cx - middle * scale
  const y = cy - (middle + 12) * scale
  if (cx < scale * 105 || width - cx < scale * 105 || cy < scale * 112) return
  return { x, y, size: scale * hairCropSize, confidence }
}

// The segmenter is strongest on faces. On a back view it can recognize
// only the crown. Grow that high-confidence seed over connected pixels
// with similar chroma and luminance, constrained to the masked scalp.
function rearHair(image: ImageData, mask: Float32Array) {
  const { data, width } = image
  const queue = new Uint32Array(mask.length)
  const seen = new Uint8Array(mask.length)
  const result = mask.slice()
  let count = 0,
    r = 0,
    b = 0,
    light = 0
  for (let y = -147; y < -68; y++)
    for (let x = -70; x <= 70; x++) {
      const i = (middle + y) * width + middle + x
      if (mask[i] < 0.85 || data[4 * i + 3] < 201) continue
      const g = data[i * 4 + 1]
      r += data[i * 4] - g
      b += data[i * 4 + 2] - g
      light += g
      seen[i] = 1
      queue[count++] = i
    }
  if (count < 260) return mask
  light /= count
  r /= count
  b /= count
  for (let head = 0; head < count; head++) {
    const start = queue[head]
    for (const i of [start - 1, start + 1, start - width, start + width]) {
      if (seen[i] || data[4 * i + 3] < 201) continue
      seen[i] = 1
      const x = (i % width) - middle,
        y = Math.floor(i / width) - middle
      if (y < -151 || y > 48 || (x / 85) ** 2 + ((y + 38) / 125) ** 2 > 1) continue
      const g = data[4 * i + 1]
      const chroma = (data[i * 4] - g - r) ** 2 + (data[i * 4 + 2] - g - b) ** 2
      if (chroma > 17 ** 2 || Math.abs(g - light) > Math.max(37, light * 0.45)) continue
      result[i] = Math.max(result[i], 0.86)
      queue[count++] = i
    }
  }
  return result
}

// Retain only segmented hair. The pose mask was applied to the crop before
// segmentation, so alpha also rejects any pixels outside the person.
export function captureHairView(image: ImageData, mask: Float32Array, view: HairView) {
  const { width, height, data } = image
  if (width !== hairCropSize || height !== width || mask.length !== width * height) return
  const at = (x: number, y: number) => (middle + Math.round(y)) * width + middle + Math.round(x)
  function coverage(y: number) {
    let n = 0
    for (let x = -123; x <= 123; x++) {
      const i = at(x, y)
      if (mask[i] > 0.76 && data[i * 4 + 3] > 200) n++
    }
    return n
  }
  // Exclude clipped, weak and long styles which the short shell cannot fit.
  if (coverage(-164) > 12 || coverage(105) > 28) return
  if (view === 'back' && coverage(-52) < 48) mask = rearHair(image, mask)
  let top = -163
  while (top < -65 && coverage(top) < 20) top++
  if (top >= -65 || coverage(-52) < 48) return
  const ys = MathUtils.clamp(-top / 127, 0.77, 1.17)
  const pixels = new Uint8ClampedArray(vw * vh * 2)
  let count = 0,
    total = 0
  for (let v = 0; v < vh; v++) {
    const y = v - viewTop
    for (let u = 0; u < vw; u++) {
      const x = u - vw / 2
      // Keep the facial oval and ear out of the sideburns.
      const forward = view === 'left' ? -x : x
      if (view !== 'back' && forward > 20 - y * 0.74 && y > -65) continue
      const i = at(x, y < 0 ? y * ys : y)
      if (!(mask[i] > 0.62) || data[i * 4 + 3] < 200) continue
      const j = (v * vw + u) * 2
      pixels[j] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11
      pixels[j + 1] = MathUtils.smoothstep(mask[i], 0.62, 0.9) * 255
      if (pixels[j + 1] > 200) {
        total += pixels[j]
        count++
      }
    }
  }
  if (count < 4600) return
  return encode(pixels, total / count)
}

// Reproject observed hair onto a head-bound shell. Retain the original
// swatch only where none of the accepted views supplies a sample.
export function addPhotoHair(body: SkinnedMesh, face: Face, encoded: string, views?: Likeness['hairViews']) {
  const decode = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
  const pixels = decode(encoded)
  const back = views?.back && decode(views.back)
  const left = views?.left && decode(views.left)
  const right = views?.right && decode(views.right)
  const sample = (x: number, y: number) =>
    (MathUtils.clamp(Math.round(2 * (y + 135)), 0, h - 1) * w + MathUtils.clamp(Math.round(2 * (x + 100)), 0, w - 1)) *
    2
  let first = 0
  for (; first < h; first++) {
    let count = 0
    for (let j = 0; j < w; j++) if (pixels[(first * w + j) * 2 + 1] > 200) count++
    if (count > 32) break
  }
  const top = Math.max(121, 136 - first / 2)
  const profile = (v: number) => {
    const y = MathUtils.lerp(-top, 55, v)
    const r = Math.sqrt(Math.max(0, 1 - ((y + 18) / (top - 18)) ** 2))
    return { y, rx: 84 * r ** 0.85, rz: 105 * r ** 0.93 }
  }
  const canvas = document.createElement('canvas')
  const width = (canvas.width = 1024),
    height = (canvas.height = 512)
  const ctx = canvas.getContext('2d')!
  const atlas = ctx.createImageData(width, height)
  for (let row = 0; row < height; row++) {
    const { y, rx, rz } = profile(row / (height - 1))
    for (let col = 0; col < width; col++) {
      const theta = (col / (width - 1) - 0.5) * 2 * Math.PI
      const side = Math.sin(theta)
      const x = rx * side
      const front = Math.cos(theta)
      const source = sample(x * 0.956, y - 4)
      const observed = pixels[source + 1] / 255
      const backLine = MathUtils.lerp(-4, 53, MathUtils.smoothstep(-front, 0.06, 0.67))
      const fringe = MathUtils.lerp(-82, backLine, MathUtils.smoothstep(Math.abs(theta), 0.88, 1.48))
      const fade = MathUtils.smoothstep(fringe - y, -2, 4)
      let alpha = Math.max(fade, observed * MathUtils.smoothstep(front, -0.28, 0.18))
      const swatch = sample(48 * Math.sin(theta * 3), -93 + 16 * Math.cos(y * 0.081))
      const light = pixels[swatch + 1] > 180 ? pixels[swatch] : 157
      let l = MathUtils.lerp(light, pixels[source], observed * MathUtils.smoothstep(front, -0.08, 0.36))
      if (views) {
        // Camera-right points to -X from the rear, -Z from the left.
        const rowOffset = (Math.round(y + viewTop) * vw + vw / 2) * 2
        const i = rowOffset - Math.round(x) * 2
        const j = rowOffset - Math.sign(side) * Math.round(rz * front) * 2
        const lateral = side > 0 ? left : right
        const a = back ? (back[i + 1] / 255) * MathUtils.smoothstep(-front, 0.25, 0.85) : 0
        const b = lateral ? (lateral[j + 1] / 255) * MathUtils.smoothstep(Math.abs(side), 0.32, 0.92) : 0
        const sum = a + b
        if (sum > 0) {
          const weight = Math.min(1, sum) * MathUtils.smoothstep(rx, 3, 28)
          const measured = ((back ? back[i] * a : 0) + (lateral ? lateral[j] * b : 0)) / sum
          l = MathUtils.lerp(l, measured, weight)
          alpha = Math.max(alpha, weight)
        }
      }
      atlas.data.set([l, l, l, alpha * 255], (row * width + col) * 4)
    }
  }
  ctx.putImageData(atlas, 0, 0)
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.flipY = false
  const g = new BufferGeometry()
  const pos: number[] = [],
    uv: number[] = [],
    indices: number[] = [],
    joints: number[] = [],
    weights: number[] = []
  const joint = body.skeleton.bones.findIndex((b) => b.name === 'Head')
  const columns = 96,
    rows = 52
  for (let row = 0; row <= rows; row++) {
    const v = (row / rows) ** 1.6
    const { y, rx, rz } = profile(v)
    for (let col = 0; col <= columns; col++) {
      const u = col / columns
      const theta = (u - 0.5) * Math.PI * 2
      const ripple = 1 + 0.008 * Math.sin(theta * 13 + y * 0.2) + 0.006 * Math.sin(theta * 27 - y * 0.48)
      pos.push(
        (rx * ripple * Math.sin(theta)) / 1000,
        frameOf(face).eyes - y / 1000,
        (25 + rz * Math.cos(theta) * ripple) / 1000
      )
      uv.push(u, v)
      joints.push(joint, 0, 0, 0)
      weights.push(1, 0, 0, 0)
      const i = row * (columns + 1) + col
      if (row && col) {
        const prev = i - columns - 1
        indices.push(prev - 1, i - 1, i)
        if (row > 1) indices.push(i, prev, prev - 1)
      }
    }
  }
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  g.setAttribute('skinIndex', new Uint16BufferAttribute(joints, 4))
  g.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
  g.setIndex(indices)
  g.computeVertexNormals()
  // The duplicated UV pole has one unused corner and a singular tangent.
  for (let i = 0; i <= columns; i++) g.attributes.normal.setXYZ(i, 0, 1, 0)
  const hair = new SkinnedMesh(
    g,
    new MeshStandardMaterial({ map, alphaTest: 0.08, transparent: true, side: DoubleSide, roughness: 0.94 })
  )
  hair.name = 'Studio_Hair'
  body.parent!.add(hair)
  hair.bind(body.skeleton, body.bindMatrix)
}
