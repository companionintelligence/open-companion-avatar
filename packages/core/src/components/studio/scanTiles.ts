import type { Portrait } from './scanPortrait'

// Tighten an existing tile around only its assigned triangles. The
// bounds are in the coordinates of the source view. Keep eight texels
// of padding and a finite magnification for very narrow islands.
type Region = {
  left: number
  top: number
  sx: number
  sy: number
  width: number
  height: number
}
export function tightenCrop<T extends Region>(region: T, [x0, y0, x1, y1]: number[]): T {
  if (!(x1 > x0 && y1 > y0)) return region
  const sx = Math.min(region.sx * 3, (region.width - 16) / (x1 - x0))
  const sy = Math.min(region.sy * 3, (region.height - 16) / (y1 - y0))
  return { ...region, left: x0, top: y0, sx, sy }
}

// Pack one face and two hand charts per camera into the bottom strip.
// Frontal portraits can additionally use a full spare tile above it.
export function detailLayout(size: number, count: number, rows: number) {
  const columns = Math.ceil(count / 2)
  const step = Math.floor(size / columns)
  const side = 2 * Math.floor(Math.min(size / 8, (step * 2) / 3) / 2)
  const bodyHeight = Math.floor((size - 2 * side) / rows)
  const regions = Array.from({ length: count }, (_, i) => {
    const x = step * (i % columns),
      y = rows * bodyHeight + Math.floor(i / columns) * side
    return [
      { x, y, side },
      { x: x + side, y, side: side / 2 },
      { x: x + side, y: y + side / 2, side: side / 2 }
    ]
  })
  return { bodyHeight, regions }
}

// Apply the registered transform in pixel-centre coordinates. Interpolate
// premultiplied colour so padding never paints a dark fringe on the skin.
export function detailSample(p: Portrait, x: number, y: number, rgb: Float32Array) {
  const fx = (x - p.left) * p.scale - 0.5,
    fy = (y - p.top) * p.scale - 0.5
  if (fx < 0 || fy < 0 || fx > p.size - 1 || fy > p.size - 1) return 0
  const ix = Math.floor(fx),
    iy = Math.floor(fy),
    a = fx - ix,
    b = fy - iy
  rgb.fill(0)
  let sum = 0
  for (let j = 0; j < 4; j++) {
    const w = (j & 1 ? a : 1 - a) * (j & 2 ? b : 1 - b)
    if (!w) continue
    const i = ((iy + (j >> 1)) * p.size + ix + (j & 1)) * 4
    const weight = (w * p.pixels[i + 3]) / 255
    for (let k = 0; k < 3; k++) rgb[k] += weight * p.pixels[i + k]
    sum += weight
  }
  if (sum > 0) for (let k = 0; k < 3; k++) rgb[k] /= sum
  return sum
}

// Identify shared borders on the welded mesh before the UV split.
export function edgeBlend(indices: Uint32Array, selection: Uint8Array, count: number) {
  const first = new Int16Array(count).fill(-1),
    edge = new Uint8Array(count)
  for (let j = 0; j < indices.length; j++) {
    const i = indices[j],
      source = selection[Math.floor(j / 3)]
    if (first[i] < 0) first[i] = source
    else if (first[i] !== source) edge[i] = 1
  }
  return edge
}

// Rasterise both windings, including near edge-on triangles. A point
// splat alone leaves small holes in front of the far wrist or jaw.
export function depthBuffer(size: number, u: Float32Array, v: Float32Array, z: Float32Array, ids: Uint32Array) {
  const buffer = new Float32Array(size * size).fill(-10)
  for (let i = 0; i < ids.length; i += 3) {
    const a = ids[i],
      b = ids[i + 1],
      c = ids[i + 2]
    const x0 = u[a],
      y0 = v[a],
      x1 = u[b],
      y1 = v[b],
      x2 = u[c],
      y2 = v[c]
    const det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
    if (Math.abs(det) < 1e-6) continue
    const left = Math.max(0, Math.ceil(Math.min(x0, x1, x2))),
      right = Math.min(size - 1, Math.floor(Math.max(x0, x1, x2)))
    const top = Math.max(0, Math.ceil(Math.min(y0, y1, y2))),
      bottom = Math.min(size - 1, Math.floor(Math.max(y0, y1, y2)))
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const s = ((x - x0) * (y2 - y0) - (y - y0) * (x2 - x0)) / det
        const t = ((y - y0) * (x1 - x0) - (x - x0) * (y1 - y0)) / det
        if (s < 0 || t < 0 || s + t > 1) continue
        const d = z[a] + s * (z[b] - z[a]) + t * (z[c] - z[a])
        const k = y * size + x
        if (buffer[k] < d) buffer[k] = d
      }
    }
  }
  return buffer
}
