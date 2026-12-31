/** A cutout is stored at capture resolution. All geometry computations use
 * subject-height units, relative to the capture's optical or torso centre. */
export type Joint2 = { x: number; y: number; z?: number }
export type Photo = {
  pixels: ImageData
  alpha: Uint8Array
  points?: Joint2[]
  face?: Joint2[]
}
export type View = Photo & {
  scale: number
  focal: number
  top: number
  span: number
  c: number
  s: number
  center: number
  field: Float32Array
  stride: number
}
export const res = 384
const pad = res / 2

// Without a model accept alpha or a studio backdrop. Compare against the
// border, using separate samples at each height for a graded backdrop.
export function matte(image: ImageData, tolerance = 39) {
  const { width: w, height: h, data } = image
  const mask = new Uint8Array(w * h)
  let alpha = 0
  for (let i = 3; i < data.length; i += 64) if (data[i] < 95) alpha++
  for (let y = 0; y < h; y++) {
    const base = y * w,
      left = 4 * (base + 2),
      right = 4 * (base + w - 3)
    for (let x = 0; x < w; x++) {
      const i = base + x,
        j = 4 * i
      if (alpha > (w * h) / 1600) {
        mask[i] = data[j + 3]
        continue
      }
      const u = x / w
      let d = 0
      for (let k = 0; k < 3; k++) d += Math.abs(data[j + k] - data[left + k] * (1 - u) - data[right + k] * u)
      mask[i] = d > tolerance * 2.2 ? 255 : 0
    }
  }
  return mask
}

// Keep the largest connected silhouette so the room can't become part of the actor.
function bounds(p: Photo) {
  const { width: w, height: h } = p.pixels
  if (w < 32 || h < 64 || w > 4096 || h > 4096 || p.alpha.length !== w * h || p.pixels.data.length !== w * h * 4)
    throw Error('Invalid photo dimensions or mask.')
  const seen = new Uint8Array(w * h),
    queue = new Int32Array(w * h)
  let largest = 0,
    top = h,
    bottom = 0,
    min = w,
    max = 0,
    keep = new Int32Array()
  for (let id = 0; id < seen.length; id++) {
    if (seen[id] || p.alpha[id] < 108) continue
    let n = 1
    queue[0] = id
    seen[id] = 1
    for (let k = 0; k < n; k++) {
      const i = queue[k],
        x = i % w
      for (let d = 0; d < 4; d++) {
        const j = d === 0 ? i - w : d === 1 ? i + w : d === 2 ? (x > 0 ? i - 1 : -1) : x < w - 1 ? i + 1 : -1
        if (j >= 0 && j < seen.length && !seen[j] && p.alpha[j] >= 108) {
          seen[j] = 1
          queue[n++] = j
        }
      }
    }
    if (n > largest) {
      keep = queue.slice(0, n)
      largest = n
    }
  }
  const alpha = new Uint8Array(w * h)
  for (const i of keep) {
    alpha[i] = 255
    const x = i % w,
      y = Math.floor(i / w)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
    min = Math.min(min, x)
    max = Math.max(max, x)
  }
  const span = bottom + 1 - top
  if (largest < w * h * 0.015 || largest > w * h * 0.86 || span < 0.35 * h || max - min > span * 1.2)
    throw Error('Use one full-length person against a plain backdrop or use transparent PNG cutouts.')
  const left = p.points?.[23],
    right = p.points?.[24]
  // The outermost silhouette points can be fingertips. Centering every
  // camera on the hands erases their front-to-back motion. For cutouts
  // without landmarks, prefer the widest connected run across the torso.
  let mid = (min + max) / 2
  if (left && right) mid = ((left.x + right.x) * w) / 2
  else {
    const centres: number[] = []
    for (let j = 0; j < 13; j++) {
      const row = Math.floor(top + (0.32 + 0.012 * j) * span) * w
      let widest = 0,
        centre = 0
      for (let start = min; start <= max; start++) {
        if (!alpha[row + start]) continue
        let end = start
        while (end < max && alpha[row + end + 1]) end++
        if (end - start > widest) {
          widest = end - start
          centre = (start + end + 1) / 2
        }
        start = end
      }
      if (widest > span * 0.07) centres.push(centre)
    }
    if (centres.length >= 7) mid = centres.sort((a, b) => a - b)[centres.length >> 1]
  }
  return { alpha, top, span, mid }
}

export function prepare(photos: Photo[], reverse = false, focal = 0): View[] {
  if (!photos.length || photos.length > 24 || (photos.length > 1 && photos.length < 4))
    throw Error('Use one front photo or 4–24 evenly spaced views from a full turn.')
  const crops = photos.map(bounds)
  const trig = photos.map((_, i) => {
    const a = ((reverse ? -1 : 1) * 2 * Math.PI * i) / photos.length
    return { c: Math.cos(a), s: Math.sin(a) }
  })
  // Keep a shared optical centre for close-range fixed camera arrays.
  const typical = crops.map((q, i) => q.span / photos[i].pixels.height).sort((a, b) => a - b)[
    Math.floor(photos.length / 2)
  ]
  // Across a fixed crop, small fluctuations in the estimated centre are
  // more likely to be arm occlusions than movement of the camera.
  const centres = crops.map((q, i) => q.mid / photos[i].pixels.width).sort((a, b) => a - b)
  const stable = photos.length >= 6 && photos.every((p) => !p.points) && centres.at(-1)! - centres[0] < 0.07
  return photos.map((p, id) => {
    const { top, span, mid, alpha } = crops[id],
      { c, s } = trig[id]
    const average = typical * p.pixels.height
    const h = photos.length > 1 && Math.abs(span - average) < average * 0.055 ? average * 0.63 + span * 0.37 : span
    const width = p.pixels.width
    const center = photos.length > 1 && focal > 0.85 ? width / 2 : stable ? centres[centres.length >> 1] * width : mid
    const stride = res + 1
    const field = new Float32Array(stride * stride)
    for (let y = 0; y <= res; y++)
      for (let x = 0; x <= res; x++) {
        const u = Math.round(center + ((x - pad) * h) / res),
          v = Math.round(top + (1 - y / res) * (span - 1))
        field[x + y * stride] = u >= 0 && u < width && alpha[u + v * width] ? 1 : -1
      }
    // Two sweeps of a signed chamfer distance transform. Distances make
    // subpixel silhouette intersections stable under a little camera shake.
    for (let pass = 0; pass < 2; pass++) {
      const sign = pass ? -1 : 1
      for (let j = 0; j < field.length; j++) {
        const i = pass ? field.length - 1 - j : j,
          d = field[i] > 0 ? 1 : -1
        let best = pass ? Math.abs(field[i]) : 36
        for (let k = 0; k < 4; k++) {
          const n = i - sign * (k === 0 ? 1 : k === 1 ? stride : k === 2 ? stride + 1 : stride - 1)
          if (n < 0 || n >= field.length) continue
          const step = k < 2 ? 1 : 1.414
          best = Math.min(best, field[n] * d < 0 ? 0.5 * step : Math.abs(field[n]) + step)
        }
        field[i] = best * d
      }
    }
    return {
      ...p,
      alpha,
      field,
      stride,
      scale: h,
      focal,
      top,
      span,
      center,
      c,
      s
    }
  })
}
export function project(v: View, x: number, z: number) {
  return (x * v.c - z * v.s) / Math.max(0.25, 1 - (x * v.s + z * v.c) * v.focal)
}
export function distance(v: View, x: number, y: number, z: number) {
  const u = (project(v, x, z) + 0.5) * res,
    r = y * res
  if (u < 0 || u >= res || r < 0 || r >= res) return -2
  const i = (u | 0) + (r | 0) * v.stride,
    t = u % 1,
    k = r % 1,
    a = v.field
  return (1 - k) * (a[i] * (1 - t) + a[i + 1] * t) + k * (a[i + v.stride] * (1 - t) + a[i + v.stride + 1] * t)
}
