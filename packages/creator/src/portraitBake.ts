import type { BufferGeometry } from 'three'
import { alignPortraitDetails } from './portraitRegistration'

type Point = { x: number; y: number }
type RGB = [number, number, number]
type Project = (view: number, x: number, y: number, z: number) => Point

/** Landmark coordinates are normalized. The direction points from the face
 * toward the camera in bind space. project() returns image pixel coordinates. */
export interface PortraitView {
  image: ImageData
  landmarks: readonly Point[]
  direction: Point & { z: number }
}

export interface PortraitBake {
  patch: string
  tone: RGB
}

// The HM08 face is a sideways island. Coordinates here are canvas pixels
// before the Three texture upload flips V, matching realMakeup and realSkin.
const atlas = 2048,
  left = 1480,
  top = 840,
  width = 524,
  height = 436
const count = width * height
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
function fade(v: number, lo: number, hi: number) {
  const t = clamp((v - lo) / (hi - lo), 0, 1)
  return t * t * (3 - 2 * t)
}
const luminance = (r: number, g: number, b: number) => 0.26 * r + 0.64 * g + 0.1 * b

// Check the container and dimensions before allocating an image decoder for
// an imported design. No source URI, camera metadata or landmarks are needed.
export function validBake(value: unknown): value is PortraitBake {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 2) return false
  const { patch, tone } = value as PortraitBake
  if (
    !Array.isArray(tone) ||
    tone.length !== 3 ||
    !tone.every((n) => Number.isInteger(n) && n > 0 && n < 256)
  )
    return false
  if (
    typeof patch !== 'string' ||
    patch.length > 1_500_000 ||
    !/^data:image\/(?:webp|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(patch)
  )
    return false
  const start = patch.indexOf(',') + 1
  if (patch.length - start < 48 || (patch.length - start) % 4 !== 0) return false
  const header = atob(patch.slice(start, start + 48))
  const bytes = Uint8Array.from(header, (c) => c.charCodeAt(0))
  const data = new DataView(bytes.buffer)
  if (patch.startsWith('data:image/png;'))
    return (
      header.startsWith('\x89PNG\r\n\x1a\n') &&
      header.slice(12, 16) === 'IHDR' &&
      data.getUint32(16) === width &&
      data.getUint32(20) === height
    )
  if (!header.startsWith('RIFF') || header.slice(8, 12) !== 'WEBP') return false
  const kind = header.slice(12, 16)
  if (kind === 'VP8X')
    return (
      (data.getUint32(24, true) & 0xffffff) === width - 1 &&
      (data.getUint32(27, true) & 0xffffff) === height - 1
    )
  if (kind === 'VP8L')
    return (data.getUint32(21, true) & 0x0fffffff) === ((height - 1) << 14) + (width - 1)
  return (
    kind === 'VP8 ' && data.getUint16(26, true) === width && data.getUint16(28, true) === height
  )
}

type Fragment = (
  pixel: number,
  a: number,
  b: number,
  c: number,
  u: number,
  v: number,
  w: number,
) => void
function raster(
  index: ArrayLike<number>,
  x: Float32Array,
  y: Float32Array,
  w: number,
  h: number,
  draw: Fragment,
) {
  for (let k = 0; k < index.length; k += 3) {
    const a = index[k],
      b = index[k + 1],
      c = index[k + 2]
    const ax = x[a],
      ay = y[a],
      bx = x[b],
      by = y[b],
      cx = x[c],
      cy = y[c]
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if (!Number.isFinite(area) || Math.abs(area) < 1e-7) continue
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5))
    const x1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx) - 0.5))
    if (x0 > x1) continue
    const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5))
    const y1 = Math.min(h - 1, Math.floor(Math.max(ay, by, cy) - 0.5))
    for (let j = y0; j <= y1; j++) {
      for (let i = x0; i <= x1; i++) {
        const dx = i + 0.5 - ax,
          dy = j + 0.5 - ay
        const v = (dx * (cy - ay) - dy * (cx - ax)) / area
        const t = (dy * (bx - ax) - dx * (by - ay)) / area
        const u = 1 - v - t
        if (u >= -1e-6 && v >= -1e-6 && t >= -1e-6) draw(j * w + i, a, b, c, u, v, t)
      }
    }
  }
}

// Ordered MediaPipe Face Mesh contours. The actual eyes, brows and teeth are
// separate animated geometry. Keep the photographed eyelid folds and outer lips.
const oval = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148,
  176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
]
const exclude = [
  [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
  [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466],
  [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191],
  [70, 63, 105, 66, 107, 55, 65, 52, 53, 46],
  [300, 293, 334, 296, 336, 285, 295, 282, 283, 276],
]

// Rasterize the outlines into the same bounded crop as the depth test. A
// distance transform softens the border independently of camera resolution.
function visibilityMask(
  view: PortraitView,
  x0: number,
  y0: number,
  scale: number,
  w: number,
  h: number,
  protectLips: boolean,
) {
  const mask = new Uint8Array(w * h)
  if (view.landmarks.length < 468) return { skin: mask.fill(255), lip: mask }
  function fill(ids: number[], value: number) {
    const poly = ids.map((i) => ({
      x: (view.landmarks[i].x * view.image.width - x0) * scale,
      y: (view.landmarks[i].y * view.image.height - y0) * scale,
    }))
    const cuts: number[] = []
    for (let row = 0; row < h; row++) {
      const y = row + 0.5
      cuts.length = 0
      for (let a = poly.length - 1, b = 0; b < poly.length; a = b++) {
        const p = poly[a],
          q = poly[b]
        if ((p.y <= y && q.y > y) || (p.y > y && q.y <= y))
          cuts.push(p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y))
      }
      cuts.sort((a, b) => a - b)
      for (let j = 1; j < cuts.length; j += 2)
        mask.fill(
          value,
          row * w + clamp(Math.ceil(cuts[j - 1] - 0.5), 0, w),
          row * w + clamp(Math.ceil(cuts[j] - 0.5), 0, w),
        )
    }
  }
  fill(oval, 255)
  for (const loop of exclude) fill(loop, 0)
  // The source outer lip can land on the cheek when an expression
  // moves a mouth corner. Exclude it from ordinary skin projection, but
  // keep it in the separate mask for contour-registered lip samples.
  const lip = protectLips ? mask.slice() : mask
  if (protectLips) fill([...lipBands[0], ...lipBands[3].slice(1, -1).reverse()], 0)
  function feather(mask: Uint8Array) {
    for (let i = 0; i < mask.length; i++)
      if (mask[i])
        mask[i] = Math.min(mask[i], i % w ? mask[i - 1] + 1 : 1, i >= w ? mask[i - w] + 1 : 1)
    for (let i = mask.length - 1; i >= 0; i--)
      if (mask[i])
        mask[i] = Math.min(
          mask[i],
          i % w === w - 1 ? 1 : mask[i + 1] + 1,
          i >= mask.length - w ? 1 : mask[i + w] + 1,
        )
  }
  if (protectLips) feather(lip)
  feather(mask)
  return { skin: mask, lip }
}

const lipBands = [
  [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291],
  [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308],
  [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308],
  [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291],
]
// The two edges use the same UV curves as the lipstick tool.
const cupid = (x: number) => 325 - 4 * Math.exp(-(((x - 13) / 9) ** 2)) + 26 * (x / 46) ** 2.6
const lowerLip = (x: number) => 383 - 32 * (x / 46) ** 2.1

// Register the two lips independently to the neutral rig's UV curves.
// The gap between landmarks 13 and 14 can contain teeth or a smile. No
// texel on the moving lips should contain that photographed expression.
function registerLips(view: PortraitView) {
  const { image, landmarks } = view
  if (landmarks.length < 468) return
  const bands = lipBands.map((line) => line.map((index) => landmarks[index]))
  const [a, b] = [bands[0][0], bands[0][10]]
  if (Math.hypot((a.x - b.x) * image.width, (a.y - b.y) * image.height) < 9) return
  return (i: number) => {
    const side = 1058 - top - Math.floor(i / width),
      x = Math.abs(side),
      y = (i % width) + left - 1509.5
    if (x >= 46 || y < 319 || y > 384) return
    const upper = y < 351
    const edge = upper ? cupid(x) : lowerLip(x)
    const inset = upper ? y - edge : edge - y
    if (inset < 0) return
    // Sample inset from both contours to avoid borrowing the dark seam.
    const toward = upper ? 347 - edge : edge - 357
    const f = 0.18 + 0.54 * clamp(inset / Math.max(1, toward), 0, 1)
    const p = 5 + (5 * side) / 46
    const j = Math.floor(p),
      s = p - j
    const outer = upper ? bands[0] : bands[3],
      inner = upper ? bands[1] : bands[2]
    const blend = (band: Point[], key: 'x' | 'y') => (1 - s) * band[j][key] + s * band[j + 1][key]
    const coord = (key: 'x' | 'y') => (1 - f) * blend(outer, key) + f * blend(inner, key)
    return { x: coord('x') * image.width, y: coord('y') * image.height }
  }
}

function sampleView(
  g: BufferGeometry,
  view: PortraitView,
  id: number,
  project: Project,
  u: Float32Array,
  v: Float32Array,
  training = false,
) {
  const { position, normal } = g.attributes,
    index = g.index!.array
  const { image, direction: d } = view
  const length = Math.hypot(d.x, d.y, d.z)
  if (!(length > 0 && Number.isFinite(length))) return
  const dx = d.x / length,
    dy = d.y / length,
    dz = d.z / length
  const n = position.count
  const x = new Float32Array(n),
    y = new Float32Array(n),
    z = new Float32Array(n),
    facing = new Float32Array(n)
  let x0 = image.width,
    x1 = 0,
    y0 = image.height,
    y1 = 0
  for (let i = 0; i < n; i++) {
    const px = position.getX(i),
      py = position.getY(i),
      pz = position.getZ(i)
    const p = project(id, px, py, pz)
    x[i] = p.x
    y[i] = p.y
    z[i] = dx * px + dy * py + dz * pz
    facing[i] = dx * normal.getX(i) + dy * normal.getY(i) + dz * normal.getZ(i)
    if (
      !Number.isFinite(p.x + p.y) ||
      u[i] < -1 ||
      u[i] > width + 1 ||
      v[i] < -1 ||
      v[i] > height + 1
    )
      continue
    x0 = Math.min(x0, p.x)
    x1 = Math.max(x1, p.x)
    y0 = Math.min(y0, p.y)
    y1 = Math.max(y1, p.y)
  }
  x0 = Math.max(0, x0 - 2)
  x1 = Math.min(image.width, x1 + 2)
  y0 = Math.max(0, y0 - 2)
  y1 = Math.min(image.height, y1 + 2)
  if (x1 - x0 < 8 || y1 - y0 < 8) return
  const size = Math.max(x1 - x0, y1 - y0)
  const scale = 768 / size
  const w = Math.ceil((x1 - x0) * scale),
    h = Math.ceil((y1 - y0) * scale)
  for (let i = 0; i < n; i++) {
    x[i] = (x[i] - x0) * scale
    y[i] = (y[i] - y0) * scale
  }
  const mask = visibilityMask(view, x0, y0, scale, w, h, training)
  const depths = new Float32Array(w * h).fill(-Infinity)
  // Include the entire surface in the visibility pass. In a profile the nose
  // can cover part of the far cheek, even where its normal faces the camera.
  raster(index, x, y, w, h, (i, a, b, c, r, s, t) => {
    const depth = z[a] * r + z[b] * s + z[c] * t
    if (depth > depths[i]) depths[i] = depth
  })
  const rgba = new Float32Array(count * 4)
  const data = image.data
  const lips = registerLips(view)
  raster(index, u, v, width, height, (i, a, b, c, r, s, t) => {
    const lip = lips?.(i)
    const cos = lip
      ? Math.max(0.66 * dz, facing[a] * r + facing[b] * s + facing[c] * t)
      : facing[a] * r + facing[b] * s + facing[c] * t
    if (!(cos > 0.12)) return
    const px = x[a] * r + x[b] * s + x[c] * t,
      py = y[a] * r + y[b] * s + y[c] * t
    if (!(px >= 0 && py >= 0 && px < w && py < h)) return
    const k = Math.floor(py) * w + Math.floor(px)
    const depth = z[a] * r + z[b] * s + z[c] * t
    if (depth < depths[k] - 0.0015 || !Number.isFinite(depths[k])) return
    const sx = (lip?.x ?? px / scale + x0) - 0.5,
      sy = (lip?.y ?? py / scale + y0) - 0.5
    const distance = lip
      ? mask.lip[Math.floor((lip.y - y0) * scale) * w + Math.floor((lip.x - x0) * scale)]
      : mask.skin[k]
    if (!distance) return
    const ix = Math.floor(sx),
      iy = Math.floor(sy)
    if (ix < 0 || iy < 0 || ix >= image.width - 1 || iy >= image.height - 1) return
    const tx = sx - ix,
      ty = sy - iy
    const j = (iy * image.width + ix) * 4,
      l = j + 4 * image.width
    const sample = (channel: number) => {
      const p = j + channel,
        q = l + channel
      return (
        ((1 - tx) * data[p] + tx * data[p + 4]) * (1 - ty) +
        ((1 - tx) * data[q] + tx * data[q + 4]) * ty
      )
    }
    const confidence =
      (cos * cos * fade(cos, 0.12, 0.55) * fade(distance, 1, lip ? 6 : 16) * sample(3)) / 255
    const out = i * 4
    if (confidence <= rgba[out + 3]) return
    for (let channel = 0; channel < 3; channel++) rgba[out + channel] = sample(channel)
    rgba[out + 3] = confidence
  })
  return { rgba, size, front: clamp(dz, 0, 1) }
}

// Coordinates within the face island. Feather the silhouette inward, leave
// the mouth seam and lash line clear even under imperfect registration.
function region(i: number) {
  const x = Math.abs(Math.floor(i / width) + top - 1058),
    y = (i % width) + left - 1509.5
  const radius = ((y - 227) / 232) ** 2 + (x / 199) ** 2
  const temple = 38 + 0.0035 * x * x
  const oval = fade(y, temple, temple + 66) * (1 - fade(radius, 0.6, 1))
  const brow = fade(((x - 82) / 67) ** 2 + ((y - 162) / 25) ** 2, 0.62, 1.5)
  const eye = fade(((x - 71) / 40) ** 2 + ((y - 205) / 16) ** 2, 0.65, 1.65)
  // Keep nostril shading on its own geometry and clear the outer edge
  // of the lips. Both are prone to double contours on angled photos.
  const nose = fade((x / 46) ** 2 + ((y - 282) / 24) ** 2, 0.61, 1.55)
  const inset = Math.min(y - cupid(x), lowerLip(x) - y, 46 - x)
  const lip = fade(inset, 0, 7) * fade(Math.abs(y - 351), 3, 11)
  const surrounding = fade(-inset, 11, 30)
  return oval * eye * (lip + surrounding) * brow * nose
}
function reference(i: number) {
  const x = Math.abs(Math.floor(i / width) + top - 1058),
    y = (i % width) + left - 1510
  return (
    (y > 236 && y < 292 && x > 54 && x < 138) ||
    (y > 96 && y < 143 && x < 79) ||
    (y > 386 && y < 419 && x < 45)
  )
}
function toneOf(data: Uint8ClampedArray | Float32Array, base = false): RGB | undefined {
  const histograms = [new Float32Array(256), new Float32Array(256), new Float32Array(256)]
  let sum = 0
  for (let i = 0; i < count; i++) {
    if (!reference(i)) continue
    const j = base ? 4 * ((top + Math.floor(i / width)) * atlas + left + (i % width)) : i * 4
    const weight = data[j + 3]
    if (!(weight > 0)) continue
    sum += weight
    for (let c = 0; c < 3; c++) histograms[c][Math.round(data[j + c])] += weight
  }
  if (sum < 30) return
  const tone = histograms.map((h) => {
    let n = sum * 0.5
    for (let i = 0; i < h.length; i++) if ((n -= h[i]) <= 0) return i
    return 255
  }) as RGB
  return luminance(...tone) > 8 && luminance(...tone) < 249 ? tone : undefined
}

const stride = width + 1
const table = () => new Float64Array((height + 1) * stride)
// Sum an inclusive square in the summed area table in constant time.
function area(v: Float64Array, i: number, r: number) {
  const x = i % width,
    y = Math.floor(i / width)
  const x0 = Math.max(0, x - r),
    x1 = Math.min(width, x + r + 1)
  const y0 = Math.max(0, y - r) * stride,
    y1 = Math.min(height, y + r + 1) * stride
  return v[y1 + x1] + v[y0 + x0] - v[y0 + x1] - v[y1 + x0]
}

// Estimate the slowly varying illumination from a weighted neighbourhood.
// A summed area table excludes hidden texels, hair and cut-outs, so that
// neither the edge of the texture nor a second view creates a dark halo.
function illumination(data: Float32Array, tone: RGB) {
  const weights = table(),
    light = table()
  const base = luminance(...tone)
  for (let y = 0, i = 0; y < height; y++) {
    let sum = 0,
      weighted = 0
    for (let x = 0; x < width; x++, i++) {
      const k = i * 4
      const r = data[k],
        g = data[k + 1],
        b = data[k + 2],
        lum = luminance(r, g, b)
      const ratio = lum / base
      const drift = Math.hypot(r - tone[0] * ratio, b - tone[2] * ratio) / Math.max(40, lum)
      // Reject clipped highlights and outlying chroma relative to this
      // person's own skin. Keep the colour variation of the outer lips.
      const lip = Math.abs(y - 218) < 55 && x > 340 && x < 411
      const chroma = 1 - fade(drift, lip ? 0.62 : 0.21, lip ? 1.1 : 0.47)
      const hairline = Math.max(fade(Math.abs(y - 218), 112, 153), 1 - fade(x, 110, 176))
      const valid =
        chroma *
        fade(ratio, 0.22 + hairline * 0.44, 0.51 + hairline * 0.4) *
        (1 - fade(lum, 232, 254))
      data[k + 3] *= region(i) * valid
      const reference =
        data[k + 3] * fade(ratio, 0.46, 0.78) * (1 - fade(ratio, 1.25, 1.6)) * (lip ? 0.14 : 1)
      sum += reference
      weighted += reference * ratio
      const j = (y + 1) * stride + x + 1
      weights[j] = weights[j - stride] + sum
      light[j] = light[j - stride] + weighted
    }
  }
  return (i: number) => clamp((area(light, i, 35) + 20) / (area(weights, i, 35) + 20), 0.61, 1.52)
}

// Compare the exposure-corrected observations of each skin texel. A glint,
// reflection or shadow can move between photos. Only suppress an isolated
// colour if two reliable cameras agree on another one. This leaves a lone
// profile observation, an ambiguous pair and consistent markings intact.
function fuse(samples: Float32Array[]) {
  const merged = samples[0]
  if (samples.length === 1) return merged
  const agreement = new Float32Array(samples.length)
  for (let k = 0; k < merged.length; k += 4) {
    let strongest = 0
    if (samples.length > 2) {
      agreement.fill(0)
      for (let i = 0; i < samples.length; i++) {
        const a = samples[i]
        if (!a[k + 3]) continue
        for (let j = i + 1; j < samples.length; j++) {
          const b = samples[j]
          if (!b[k + 3]) continue
          // RGB values are relative to the median complexion of each view.
          const distance = Math.max(
            Math.abs(a[k] - b[k]),
            Math.abs(a[k + 1] - b[k + 1]),
            Math.abs(a[k + 2] - b[k + 2]),
          )
          // A reliable peer can confirm a weaker observation. A weak pair
          // cannot veto a strong observation at the edge of its visibility.
          const match = 1 - fade(distance, 0.08, 0.24)
          agreement[i] = Math.max(agreement[i], b[k + 3] * match)
          agreement[j] = Math.max(agreement[j], a[k + 3] * match)
          strongest = Math.max(strongest, Math.min(a[k + 3], b[k + 3]) * match)
        }
      }
    }
    let r = 0,
      g = 0,
      b = 0,
      weight = 0
    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i]
      const w = sample[k + 3] * (1 - fade(strongest - agreement[i], 0.05, 0.5))
      r += w * sample[k]
      g += w * sample[k + 1]
      b += w * sample[k + 2]
      weight += w
    }
    // Reuse the first view's buffer once all cameras have been sampled.
    merged[k + 3] = weight
    if (!weight) continue
    merged[k] = r / weight
    merged[k + 1] = g / weight
    merged[k + 2] = b / weight
  }
  return merged
}

function faceUV(geometry: BufferGeometry) {
  const { position, normal, uv } = geometry.attributes
  if (!geometry.index || !normal || !position || !uv)
    throw Error('The portrait needs indexed skin with normals and UVs.')
  const u = Float32Array.from({ length: position.count }, (_, i) => uv.getX(i) * atlas - left)
  const v = Float32Array.from({ length: position.count }, (_, i) => (1 - uv.getY(i)) * atlas - top)
  return { u, v }
}

// Compare the two diffuse maps on exactly the same visible texels of the
// fitted mesh. The reference is raw camera RGB before exposure correction.
// No hair, brows, lip contours, makeup masks or reference pixels are saved.
export function compareSkin(
  geometry: BufferGeometry,
  view: PortraitView,
  project: Project,
  base: Uint8ClampedArray,
  fitted: Uint8ClampedArray,
) {
  if (base.length !== count * 4 || fitted.length !== count * 4)
    throw Error('Expected two portrait texture islands.')
  const { u, v } = faceUV(geometry)
  const pixels = sampleView(geometry, view, 0, project, u, v)?.rgba
  let texels = 0,
    before = 0,
    after = 0
  if (pixels)
    for (let i = 0; i < count; i++) {
      if (!reference(i) || pixels[4 * i + 3] < 0.5 || region(i) < 0.9) continue
      for (let channel = 0; channel < 3; channel++) {
        const j = 4 * i + channel
        before += Math.abs(base[j] - pixels[j])
        after += Math.abs(fitted[j] - pixels[j])
      }
      texels++
    }
  if (texels < 100) throw Error('Insufficient visible skin for comparison.')
  return { texels, baseMAE: before / (3 * texels), fittedMAE: after / (3 * texels) }
}

/** CPU-only core. The output is one small RGBA island in the atlas, never
 * a copy of the photograph. Coverage counts accepted UV texels per view. */
export function projectPortrait(
  geometry: BufferGeometry,
  views: readonly PortraitView[],
  project: Project,
) {
  const { u, v } = faceUV(geometry)
  const samples: Float32Array[] = []
  const tone: RGB = [0, 0, 0]
  let total = 0,
    anchor = 0,
    strongest = 0
  const coverage = views.map((view, id) => {
    const sample = sampleView(geometry, view, id, project, u, v, true)
    if (!sample) return 0
    const data = sample.rgba
    const median = toneOf(data)
    if (!median) return 0
    const field = illumination(data, median)
    const quality = 0.4 + 0.6 * fade(sample.size, 80, 460)
    let pixels = 0,
      mass = 0
    for (let i = 0; i < count; i++) {
      const k = i * 4,
        weight = data[k + 3] * quality
      data[k + 3] = weight > 0.003 ? weight : 0
      if (!data[k + 3]) continue
      pixels++
      mass += weight
      const gain = 1 / (0.15 + 0.85 * field(i))
      for (let c = 0; c < 3; c++) data[k + c] = (gain * data[k + c]) / Math.max(1, median[c])
    }
    samples.push(data)
    // Correct exposure and white balance before fusing the views. Prefer
    // frontal, evenly visible input for the common neck and body tint.
    const influence = mass * (0.25 + 0.75 * sample.front)
    for (let c = 0; c < 3; c++) tone[c] += median[c] * influence
    if (influence > strongest) {
      strongest = influence
      anchor = samples.length - 1
    }
    total += influence
    return pixels
  })
  if (!(total > 100)) throw Error('Too little visible skin. Try a clear portrait in even light.')
  for (let c = 0; c < 3; c++) tone[c] = clamp(Math.round(tone[c] / total), 1, 255)
  alignPortraitDetails(samples, anchor, width, height)
  const merged = fuse(samples)
  const pixels = new Uint8ClampedArray(count * 4)
  for (let i = 0; i < count; i++) {
    const k = 4 * i,
      w = merged[k + 3]
    if (!w) continue
    for (let c = 0; c < 3; c++) {
      // Restore fine contrast softened by bilinear sampling. Never sharpen
      // across the edge of the measured area.
      const center = merged[k + c]
      let sum = 0,
        n = 0
      for (const j of [k - 4, k + 4, k - 4 * width, k + 4 * width])
        if (merged[j + 3] > 0.04) {
          sum += merged[j + c]
          n++
        }
      pixels[k + c] = tone[c] * (center + (n === 4 ? 0.28 * (center - sum * 0.25) : 0))
    }
    pixels[k + 3] = Math.round(235 * region(i) * (1 - Math.exp(-3.5 * w)))
  }
  return { pixels, tone, coverage }
}

export function bakePortrait(
  geometry: BufferGeometry,
  views: readonly PortraitView[],
  project: Project,
  stats?: (coverage: number[]) => void,
): PortraitBake {
  const { pixels, tone, coverage } = projectPortrait(geometry, views, project)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')!.putImageData(new ImageData(pixels, width, height), 0, 0)
  // This patch drives both colour and fine surface relief. Lossy block
  // boundaries would also be interpreted as physical ridges on the skin.
  const bake = { patch: canvas.toDataURL('image/png'), tone }
  if (!validBake(bake)) throw Error('Could not encode the skin patch.')
  stats?.(coverage)
  return bake
}

// Regrade the whole CC0 atlas with a monotone per-channel curve. Its neck,
// ears, hands, scalp and any unobserved skin retain their own fine detail.
export function compositePortrait(base: Uint8ClampedArray, patch: Uint8ClampedArray, tone: RGB) {
  const source = toneOf(base, true)
  if (!source) throw Error('Missing skin colour reference in the portrait atlas.')
  const tables = tone.map((target, c) =>
    Uint8ClampedArray.from({ length: 256 }, (_, i) => {
      const scaled = target * ((i + 1) / (source[c] + 1)) ** 0.93
      return scaled <= target
        ? scaled
        : target + (255 - target) * (1 - Math.exp(-(scaled - target) / Math.max(1, 255 - target)))
    }),
  )
  for (let i = 0; i < base.length; i += 4) {
    base[i] = tables[0][base[i]]
    base[i + 1] = tables[1][base[i + 1]]
    base[i + 2] = tables[2][base[i + 2]]
  }
  // Suppress only the low-frequency colour difference between donor and
  // regraded atlas. Feathering alone leaves a cast along the cheek and jaw.
  const weights = table(),
    delta = table(),
    light = table()
  // Accumulate luminance first, before modifying any channels of the atlas.
  for (let c = -1; c < 3; c++) {
    const field = c < 0 ? light : delta
    for (let y = 0, j = 0; y < height; y++) {
      let mass = 0,
        sum = 0
      for (let x = 0; x < width; x++, j++) {
        const i = 4 * ((top + y) * atlas + left + x)
        const w = patch[4 * j + 3] / 255
        mass += w
        const diff = (ch: number) => patch[4 * j + ch] - base[i + ch]
        sum += w * (c < 0 ? (diff(0) + 2 * diff(1) + diff(2)) / 4 : diff(c))
        const k = (y + 1) * stride + x + 1
        if (c < 0) weights[k] = weights[k - stride] + mass
        field[k] = field[k - stride] + sum
      }
    }
    if (c < 0) continue
    for (let j = 0; j < count; j++) {
      const weight = patch[4 * j + 3] / 255
      if (!weight) continue
      const i = 4 * ((top + Math.floor(j / width)) * atlas + left + (j % width)) + c
      const mass = Math.max(1, area(weights, j, 32))
      const mean = area(delta, j, 32) / mass
      // Keep broad pigmentation on well-observed skin. Still remove the
      // low-frequency shadow and match the atlas around holes and edges.
      const coverage = fade(mass / (65 * 65), 0.49, 0.84)
      const chroma = mean - area(light, j, 32) / mass
      // A low-pass match to the donor alone restores broad donor features
      // even through fully observed skin. Retain a bounded portion of the
      // measured difference where surrounding cameras cover the patch.
      const tint = coverage * (0.51 * clamp(mean, -48, 48) + clamp(0.2 * chroma, -8, 8))
      base[i] += weight * (patch[4 * j + c] - base[i] - 0.84 * mean + tint)
    }
  }
}

export async function readPortraitPatch(bake: PortraitBake) {
  if (!validBake(bake)) throw Error('Invalid local skin patch.')
  const img = new Image()
  img.src = bake.patch
  await img.decode()
  if (img.naturalWidth !== width || img.naturalHeight !== height)
    throw Error('Unexpected portrait patch dimensions.')
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const face = canvas.getContext('2d')!
  face.drawImage(img, 0, 0)
  return face.getImageData(0, 0, width, height).data
}
export function applyPortraitBake(
  ctx: CanvasRenderingContext2D,
  bake: PortraitBake,
  patch: Uint8ClampedArray,
) {
  const base = ctx.getImageData(0, 0, atlas, atlas)
  compositePortrait(base.data, patch, bake.tone)
  ctx.putImageData(base, 0, 0)
}
