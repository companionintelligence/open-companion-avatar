import { probability } from './scanHair'
import { surfaceGloss } from './scanFeatures'
import type { Camera } from './scanSurface'

type Texture = {
  size: number
  pixels: Uint8ClampedArray
  positions: Float32Array
  indices: Uint32Array
  normals: Float32Array
  uv: Float32Array
}

// Estimate surface response on the same charts as base colour. Values
// are artist priors, not calibrated measurements of reflectance.
export function finishMaps(
  { size, pixels, positions: p, indices, uv, normals }: Texture,
  cameras: Camera[] = [],
  handFinish?: Float32Array
) {
  const front = cameras[0]
  const side = Math.floor(size / 2),
    n = side * side
  const normal = new Uint8ClampedArray(4 * n)
  const roughness = new Uint8ClampedArray(4 * n)
  const gloss = front?.face && front.face.length >= 468 ? surfaceGloss(front.face, 1 / front.scale) : undefined
  const finish = new Float32Array(p.length / 3)
  for (let i = 0; i < finish.length; i++) {
    const x = p[3 * i],
      y = p[3 * i + 1],
      z = p[3 * i + 2]
    if (handFinish?.[i]) {
      finish[i] = handFinish[i]
      continue
    }
    const head = Math.max(0, Math.min(1, (y - 1.41) / 0.11)) * Math.max(0, Math.min(1, (0.24 - Math.abs(x)) / 0.08))
    let sheen = 0
    if (head && front && gloss && normals[3 * i + 2] > 0.2) {
      const f = front.scale / (1 - z / front.distance)
      const u = front.cx + x * f,
        v = front.cy + (0.89 - y) * (front.verticalScale ?? f)
      sheen = gloss(u, v)
    }
    // Average masks from the visible side only. The top of the head
    // is above the lenses, so sample just inside its outline.
    let hair = 0,
      votes = 0
    if (head)
      for (const c of cameras) {
        if (!c.hair) continue
        const facing = normals[3 * i] * c.sin + normals[3 * i + 2] * c.cos
        if (facing < 0.15 && y < 1.72) continue
        const f = c.scale / (1 - (x * c.sin + z * c.cos) / c.distance)
        const u = Math.round(c.cx + f * (x * c.cos - z * c.sin))
        const v = Math.round(c.cy + (0.89 - y) * (c.verticalScale ?? f) + (y >= 1.72 ? 0.007 * c.scale : 0))
        const weight = Math.max(0.1, facing)
        hair += (weight * probability(c, u, v)) / 255
        votes += weight
      }
    const skin = head * (1 - hair / Math.max(1, votes))
    finish[i] = 0.88 - 0.19 * skin - 0.36 * sheen
  }
  // Barycentric interpolation follows the original surface even when the
  // same face feature is split over several differently scaled charts.
  const field = new Float32Array(n)
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2]
    const x0 = uv[2 * a] * side - 0.5,
      y0 = uv[2 * a + 1] * side - 0.5
    const x1 = uv[2 * b] * side - 0.5,
      y1 = uv[2 * b + 1] * side - 0.5
    const x2 = uv[2 * c] * side - 0.5,
      y2 = uv[2 * c + 1] * side - 0.5
    const dx = x1 - x0,
      dy = y1 - y0,
      ex = x2 - x0,
      ey = y2 - y0
    const det = dx * ey - dy * ex
    if (Math.abs(det) < 1e-6) continue
    const left = Math.max(0, Math.ceil(Math.min(x0, x1, x2))),
      right = Math.min(side - 1, Math.floor(Math.max(x0, x1, x2)))
    const top = Math.max(0, Math.ceil(Math.min(y0, y1, y2))),
      bottom = Math.min(side - 1, Math.floor(Math.max(y0, y1, y2)))
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) {
        const s = ((x - x0) * ey - (y - y0) * ex) / det
        const t = (dx * (y - y0) - dy * (x - x0)) / det
        if (s >= 0 && t >= 0 && s + t <= 1)
          field[y * side + x] = (1 - s - t) * finish[a] + s * finish[b] + t * finish[c]
      }
  }
  // Only narrow-band luminance variations contribute to micro relief.
  // Large contrast steps (e.g. brows, printed text) and UV borders stay
  // flat. Avoid baking the large-scale key light into the normals.
  const light = new Float32Array(n)
  const tone = (i: number) => pixels[i] + 2 * pixels[i + 1] + pixels[i + 2]
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const i = y * side + x
      if (!field[i]) continue
      const a = 8 * (y * size + x),
        b = a + 4 * size
      light[i] = (tone(a) + tone(a + 4) + tone(b) + tone(b + 4)) / 16
    }
  const relief = new Float32Array(n)
  for (let i = side + 1; i < n - side - 1; i++) {
    if (!field[i] || !field[i - 1] || !field[i + 1] || !field[i - side] || !field[i + side]) continue
    const high = light[i] - (light[i - 1] + light[i + 1] + light[i - side] + light[i + side]) * 0.25
    relief[i] = high / (1 + (high / 9) ** 2)
  }
  for (let i = 0; i < n; i++) {
    const k = 4 * i
    const r = field[i] || field[i - 1] || field[i + 1] || field[i - side] || field[i + side] || 0.88
    const gain = field[i] && r >= 0.49 ? 0.013 : 0
    const dx = gain * ((relief[i - 1] || 0) - (relief[i + 1] || 0))
    const dy = gain * ((relief[i - side] || 0) - (relief[i + side] || 0))
    const inv = 127.5 / Math.sqrt(1 + dx * dx + dy * dy)
    normal[k] = 127.5 + dx * inv
    normal[k + 1] = 127.5 + dy * inv
    normal[k + 2] = 127.5 + inv
    normal[k + 3] = 255
    roughness[k] = roughness[k + 3] = 255
    roughness[k + 1] = r * 255
    // The metallic (blue) channel stays zero.
  }
  return { normal, roughness, side }
}
