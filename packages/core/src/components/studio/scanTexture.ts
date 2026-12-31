import { BufferAttribute, BufferGeometry } from 'three'
import { fitSplats } from './scanSplat'
import { correctExposure } from './scanExposure'
import { fitRadiance } from './scanRadiance'
import { levelSeams } from './scanSeams'
import { outlineMatch } from './scanChecks'
import { depthBuffer, detailLayout, detailSample, edgeBlend, tightenCrop } from './scanTiles'
import type { Portrait } from './scanPortrait'
import { coherentViews, atlasLayout } from './scanViews'
import { projectDown, type Camera, type Surface } from './scanSurface'
export { fillFingerGaps } from './scanHandTexture'

function project(
  { positions, indices }: Surface,
  view: Camera,
  normals: Float32Array,
  front: boolean,
  tileW: number,
  tileH: number
) {
  const { width, height, sin, cos, cx, cy, scale, distance, mask } = view
  const count = positions.length / 3
  const u = new Float32Array(count),
    v = new Float32Array(count),
    score = new Float32Array(count)
  const depth = new Float32Array(count)
  const samples = new Float32Array(3 * count).fill(-1)
  const w = 512
  const cols = new Float32Array(count),
    rows = new Float32Array(count)
  let left = width,
    top = height,
    right = 0,
    bottom = 0
  for (let i = 0; i < count; i++) {
    const a = i * 3,
      x = positions[a],
      y = positions[a + 1],
      b = positions[a + 2]
    depth[i] = sin * x + cos * b
    const f = scale / (1 - depth[i] / distance)
    u[i] = cx + f * (x * cos - b * sin)
    v[i] = cy + projectDown(0.89 - y, f, view.verticalScale)
    left = Math.min(left, u[i])
    right = Math.max(right, u[i])
    top = Math.min(top, v[i])
    bottom = Math.max(bottom, v[i])
    cols[i] = 256 + ((u[i] - cx) * 222) / scale
    rows[i] = 256 + ((v[i] - cy) * 222) / scale
  }
  const z = depthBuffer(w, cols, rows, depth, indices)
  const sx = (tileW - 16) / (right - left),
    sy = (tileH - 16) / (bottom - top)
  for (let i = 0; i < count; i++) {
    const a = i * 3
    const facing =
      normals[a] * (sin - positions[a] / distance) +
      (normals[a + 1] * (view.verticalScale ? Math.max(0, 0.44 - positions[a + 1]) : 0.89 - positions[a + 1])) /
        distance +
      normals[a + 2] * (cos - positions[a + 2] / distance)
    const column = Math.round(256 + ((u[i] - cx) * 222) / scale),
      row = Math.round(256 + ((v[i] - cy) * 222) / scale)
    const blocked = column < 0 || row < 0 || column >= w || row >= w || z[row * w + column] > depth[i] + 0.012
    const inside =
      u[i] >= 0 && u[i] < width && v[i] >= 0 && v[i] < height && mask[Math.floor(v[i]) * width + Math.floor(u[i])]
    const index = Math.floor(v[i]) * width + Math.floor(u[i])
    const inset = Math.ceil(scale * (positions[a + 1] > 1.47 ? 0.019 : 0.01))
    const safe =
      inside && mask[index - inset] && mask[index + inset] && mask[index - width * inset] && mask[index + width * inset]
    if (!blocked && inside && facing > 0.12) {
      const k = index * 4
      const radius = Math.min(3, Math.max(1, Math.round(scale * 0.004)))
      const r = 4 * radius
      // Match low frequencies. Preserve pores, hair and textile detail
      // from the selected photo when rasterizing the actual texels.
      for (let c = 0; c < 3; c++) {
        const l = k + c
        const rgb = view.pixels
        samples[a + c] = safe
          ? (4 * rgb[l] + rgb[l + r] + rgb[l - r] + rgb[l + r * width] + rgb[l - r * width]) / 8
          : rgb[l]
      }
    }
    // Straight-on eyes and mouth should come from the same photograph.
    const face = front && safe && positions[a + 1] > 1.54 && Math.abs(positions[a]) < 0.058
    score[i] =
      (0.001 + Math.max(0, facing) ** 3) * (blocked ? 0.001 : 1) * (safe ? 1 : inside ? 0.07 : 0.003) * (face ? 3 : 1)
    u[i] = (u[i] - left) * sx + 8
    v[i] = (v[i] - top) * sy + 8
  }
  return {
    view,
    u,
    v,
    score,
    sx,
    sy,
    left,
    top,
    samples,
    check: {
      angle: Math.round((Math.atan2(sin, cos) * 1800) / Math.PI) / 10,
      overlap: Math.round(outlineMatch(z, view) * 1000) / 1000
    }
  }
}
type Projection = ReturnType<typeof project>

// Build a robust local colour estimate from all unobstructed cameras.
// Suppress inconsistent foregrounds (e.g. fingers in front of a hip) and
// carry a low-frequency correction across UV cuts. Each triangle keeps
// the high-frequency detail from one photograph without double edges.
function balance(projections: Projection[], positions: Float32Array, indices: Uint32Array, normals: Float32Array) {
  const consensus = new Float32Array(positions.length)
  const weights = new Float32Array(positions.length / 3)
  const rgb = [0, 0, 0],
    channel: number[] = []
  const front = projections[0]
  for (let i = 0; i < weights.length; i++) {
    const k = i * 3
    const facial = positions[k + 1] > 1.49 && Math.abs(positions[k]) < 0.16
    for (let c = 0; c < 3; c++) {
      channel.length = 0
      for (const p of projections) if (p.samples[k + c] >= 0) channel.push(p.samples[k + c])
      if (channel.length < 3) break
      channel.sort((a, b) => a - b)
      rgb[c] = channel[channel.length >> 1]
    }
    if (!channel.length) continue
    for (const p of projections) {
      const sample = p.samples
      if (sample[k] < 0) continue
      const diff = Math.abs(sample[k] - rgb[0]) + Math.abs(sample[k + 1] - rgb[1]) + Math.abs(sample[k + 2] - rgb[2])
      if (channel.length >= 3) p.score[i] /= 1 + (diff / 105) ** 4
      // Give eyes and lips one primary source, gradually releasing the
      // constraint through the temples where the frontal view foreshortens.
      if (facial && p === front && p.score[i] > 0.08) {
        const center = front.view.face?.[1]
        const dx = center ? Math.abs((p.u[i] - 8) / p.sx + p.left - center.x) / p.view.scale : Math.abs(positions[k])
        const t =
          Math.max(0, Math.min(1, (0.078 - dx) / 0.031)) * Math.max(0, Math.min(1, (positions[k + 1] - 1.49) / 0.05))
        p.score[i] *= 1 + 6 * t * t
      }
      // A sharp frontal or oblique portrait wins its visible detail, but
      // must not dictate the low-frequency lighting of the other cameras.
      const w = Math.pow(Math.min(1, p.score[i]), facial ? 0.43 : 0.65)
      if (facial && p.view.portrait && p !== front && p.score[i] > 0.1) {
        const crop = p.view.portrait
        const x = Math.floor(((p.u[i] - 8) / p.sx + p.left - crop.left) * crop.scale)
        const y = Math.floor(((p.v[i] - 8) / p.sy + p.top - crop.top) * crop.scale)
        if (x >= 0 && x < crop.size && y >= 0 && y < crop.size)
          p.score[i] *= 1 + (1.7 * crop.pixels[(y * crop.size + x) * 4 + 3]) / 255
      }
      for (let c = 0; c < 3; c++) consensus[k + c] += sample[k + c] * w
      weights[i] += w
    }
    if (weights[i]) for (let c = 0; c < 3; c++) consensus[k + c] /= weights[i]
  }
  // Diffuse only small colour differences on the welded geometry. This
  // equalizes adjacent cameras' exposure without blurring the atlas itself.
  const sums = new Float32Array(positions.length),
    totals = new Float32Array(weights.length)
  for (let pass = 0; pass < 3; pass++) {
    sums.fill(0)
    totals.fill(0)
    for (let j = 0; j < indices.length; j++) {
      const i = indices[j],
        n = indices[j % 3 === 2 ? j - 2 : j + 1]
      if (!weights[i] || !weights[n]) continue
      const a = i * 3,
        b = n * 3
      const d =
        (consensus[a] - consensus[b]) ** 2 +
        (consensus[a + 1] - consensus[b + 1]) ** 2 +
        (consensus[a + 2] - consensus[b + 2]) ** 2
      const w = 1 / (1 + d / 2200)
      for (let c = 0; c < 3; c++) sums[a + c] += consensus[b + c] * w
      totals[i] += w
    }
    for (let i = 0; i < weights.length; i++) {
      const keep = positions[3 * i + 1] > 1.46 ? 4 : 14
      for (let c = 0; c < 3; c++)
        consensus[3 * i + c] = (keep * consensus[3 * i + c] + sums[3 * i + c]) / (keep + totals[i])
    }
  }
  // Preserve actual observations before samples become signed chart corrections.
  const field = fitSplats(projections, normals)
  for (const p of projections) {
    const { samples } = p
    for (let i = 0; i < weights.length; i++) {
      const k = i * 3
      const amount = positions[k + 1] > 1.46 ? 0.96 : 0.84
      const valid = samples[k] >= 0 && weights[i] > 0
      for (let c = 0; c < 3; c++) {
        samples[k + c] = valid ? Math.max(-50, Math.min(50, (consensus[k + c] - samples[k + c]) * amount)) : 0
      }
    }
  }
  return { consensus, weights, field }
}

// Source pixel coordinates remain shared. A detailed chart has only an
// affine transform and an offset, never a second full-size vertex buffer.
type Chart = {
  view: Camera
  sx: number
  sy: number
  left: number
  top: number
  offset: number
  width: number
  height: number
  id: number
  detail?: Portrait
}

function detailPatch(p: Projection, chart: Chart, a: number, b: number, c: number) {
  const inside = (i: number) => {
    const u = ((p.u[i] - 8) / p.sx + p.left - chart.left) * chart.sx + 8
    const v = ((p.v[i] - 8) / p.sy + p.top - chart.top) * chart.sy + 8
    return u >= 7 && u < chart.width - 7 && v >= 7 && v < chart.height - 7
  }
  return inside(a) && inside(b) && inside(c)
}

const rgb = new Float32Array(3)
function pixel(chart: Chart, x: number, y: number, src: number, k: number, atlas: Uint8ClampedArray) {
  const { view, detail } = chart
  // Bilinear sampling cannot mix a matte pixel with its background.
  const left = Math.floor(x - 0.5),
    top = Math.floor(y - 0.5)
  const dx = x - 0.5 - left,
    dy = y - 0.5 - top
  const a = top * view.width + left,
    b = a + view.width
  const clean =
    left >= 0 &&
    left + 1 < view.width &&
    top >= 0 &&
    top + 1 < view.height &&
    view.mask[a] &&
    view.mask[a + 1] &&
    view.mask[b] &&
    view.mask[b + 1]
  const px = view.pixels
  for (let j = 0; j < 3; j++) {
    atlas[k + j] = clean
      ? (1 - dy) * ((1 - dx) * px[4 * a + j] + dx * px[4 * (a + 1) + j]) +
        dy * ((1 - dx) * px[4 * b + j] + dx * px[4 * (b + 1) + j])
      : px[src * 4 + j]
  }
  const apply = (patch: Portrait) => {
    const alpha = detailSample(patch, x, y, rgb)
    if (alpha) for (let j = 0; j < 3; j++) atlas[k + j] += alpha * (rgb[j] - atlas[k + j])
  }
  if (detail) apply(detail)
  if (view.portrait) apply(view.portrait)
}

// Rasterise *only* the triangles assigned to a tile. No complete frames,
// backgrounds, file names or camera metadata are embedded in the GLB.
function rasterize(
  p: Projection,
  a: number,
  b: number,
  c: number,
  chart: Chart,
  seams: ReturnType<typeof balance> & { edge: Uint8Array },
  size: number,
  atlas: Uint8ClampedArray
) {
  const { view, sx, sy, left, top, offset } = chart
  const xx = (i: number) => 8 + ((p.u[i] - 8) / p.sx + p.left - left) * sx
  const yy = (i: number) => 8 + ((p.v[i] - 8) / p.sy + p.top - top) * sy
  const ax = xx(a),
    ay = yy(a),
    bx = xx(b),
    by = yy(b),
    cx = xx(c),
    cy = yy(c)
  const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  if (Math.abs(det) < 1e-6) return
  const endY = Math.ceil(Math.max(ay, by, cy)),
    endX = Math.ceil(Math.max(ax, bx, cx))
  for (let y = Math.floor(Math.min(ay, by, cy)); y <= endY; y++) {
    const ty = (y + 0.5 - 8) / sy + top,
      py = Math.floor(ty)
    if (py < 0 || py >= view.height) continue
    for (let x = Math.floor(Math.min(ax, bx, cx)); x <= endX; x++) {
      const s = ((x + 0.5 - ax) * (cy - ay) - (y + 0.5 - ay) * (cx - ax)) / det
      const t = ((y + 0.5 - ay) * (bx - ax) - (x + 0.5 - ax) * (by - ay)) / det
      if (s < -0.15 || t < -0.15 || s + t > 1.15) continue
      const tx = (x + 0.5 - 8) / sx + left,
        px = Math.floor(tx)
      if (px < 0 || px >= view.width) continue
      const src = py * view.width + px
      if (!view.mask[src]) continue
      const k = (offset + y * size + x) * 4
      pixel(chart, tx, ty, src, k, atlas)
      const seam = seams.edge[a] * (1 - s - t) + seams.edge[b] * s + seams.edge[c] * t
      const soften = seam > 0.32 && seams.weights[a] && seams.weights[b] && seams.weights[c]
      for (let d = 0; d < 3; d++) {
        const correction = p.samples[3 * a + d] * (1 - s - t) + p.samples[3 * b + d] * s + p.samples[3 * c + d] * t
        const value = atlas[k + d] + correction
        if (soften) {
          const weld =
            seams.consensus[a * 3 + d] * (1 - s - t) + seams.consensus[b * 3 + d] * s + seams.consensus[c * 3 + d] * t
          // Fade from both sides to the same low-frequency value at
          // a cut. Retain sharper detail on the higher-density chart.
          const f = Math.min(1, (seam - 0.32) / 0.68)
          const strength = chart.detail || view.portrait?.closeup ? 0.36 : 0.76
          atlas[k + d] = value + (weld - value) * strength * f * f
        } else atlas[k + d] = value
      }
      atlas[k + 3] = 255
    }
  }
}

// Grow valid texels, including narrow UV islands. Padding avoids dark
// hairline cracks when the GPU filters across a camera boundary.
function pad(pixels: Uint8ClampedArray, size: number) {
  const data = new Uint32Array(pixels.buffer)
  const queue = new Uint32Array(data.length)
  let end = 0,
    head = 0
  for (let i = size; i < data.length - size; i++)
    if (data[i] && !(data[i + 1] && data[i - 1] && data[i + size] && data[i - size])) queue[end++] = i
  const steps = [1, -1, size, -size]
  for (let j = 0; j < 16; j++) {
    const stop = end
    for (; head < stop; head++) {
      const i = queue[head]
      for (const step of steps) {
        const k = i + step
        if (k >= 0 && k < data.length && !data[k]) {
          data[k] = data[i]
          queue[end++] = k
        }
      }
    }
  }
  return queue
}

export function projectCameras(surface: Surface, cameras: Camera[], tileW: number, tileH: number) {
  const { positions, indices } = surface
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(positions, 3))
  g.setIndex(new BufferAttribute(indices, 1))
  g.computeVertexNormals()
  const normals = g.attributes.normal.array as Float32Array
  const projections = cameras.map((view, i) => project(surface, view, normals, i === 0, tileW, tileH))
  return { projections, normals }
}

/** Consumes the scan worker’s transferred colour buffers, including detail crops. */
export function paint(surface: Surface, cameras: Camera[], size = 4096) {
  const { positions, indices } = surface
  const hd = cameras.some((c, i) => c.details || (i > 0 && c.portrait))
  const { cols, rows, priorities } = atlasLayout(cameras.length, !!cameras[0].portrait || hd)
  const layout = detailLayout(size, cameras.length, rows)
  const tileW = Math.floor(size / cols),
    tileH = hd ? layout.bodyHeight : Math.floor(size / rows)
  const { projections, normals } = projectCameras(surface, cameras, tileW, tileH)
  correctExposure(projections)
  const colors = balance(projections, positions, indices, normals)
  const { field } = colors
  const selected = coherentViews(
    indices,
    projections.map((p) => p.score)
  )
  const seams = {
    ...colors,
    edge: edgeBlend(indices, selected, positions.length / 3)
  }
  let slots = 0
  const charts = projections.map((p, index) => {
    const { view, sx, sy, left, top } = p
    const offset = (i: number) => (i % cols) * tileW + Math.floor(i / cols) * tileH * size
    const body = {
      view,
      sx,
      sy,
      left,
      top,
      offset: offset(index),
      width: tileW,
      height: tileH,
      id: slots++
    }
    const entries: Chart[] = []
    const primary = priorities.indexOf(index)
    if (primary >= 0 && (view.portrait || view.details)) {
      const center = view.face?.[1] ?? view.pose[0]
      const extent = 0.175 * (view.verticalScale ?? view.scale)
      entries.push({
        view,
        left: center.x - extent,
        top: center.y - extent,
        sx: (tileW - 16) / (2 * extent),
        sy: (tileH - 16) / (2 * extent),
        width: tileW,
        height: tileH,
        offset: offset(cameras.length + primary),
        detail: view.details?.[0],
        id: slots++
      })
    }
    const details = view.details ?? (view.portrait ? [view.portrait] : [])
    for (const [j, d] of details.entries()) {
      if (j === 0 && primary >= 0) continue
      const { x, y, side } = layout.regions[index][j]
      const scale = ((side - 16) * d.scale) / d.size
      entries.push({
        view,
        left: d.left,
        top: d.top,
        width: side,
        height: side,
        sx: scale,
        sy: scale,
        offset: y * size + x,
        detail: d === view.portrait ? undefined : d,
        id: slots++
      })
    }
    return { body, entries }
  })
  // Decide visibility once, before changing any transforms. A frontal
  // close-up can now use most of the spare tile instead of sharing its
  // resolution with empty margins around the head.
  const bounds = Array.from({ length: slots }, () => [Infinity, Infinity, -Infinity, -Infinity])
  const assigned = new Uint16Array(selected.length)
  const all = charts.flatMap(({ body, entries }) => [body, ...entries])
  for (let j = 0; j < selected.length; j++) {
    const p = projections[selected[j]],
      { body, entries } = charts[selected[j]]
    const i = j * 3
    const chart = entries.find((chart) => detailPatch(p, chart, indices[i], indices[i + 1], indices[i + 2])) ?? body
    assigned[j] = chart.id
    const box = bounds[chart.id]
    for (let l = i; l < i + 3; l++) {
      const k = indices[l]
      const u = (p.u[k] - 8) / p.sx + p.left,
        v = (p.v[k] - 8) / p.sy + p.top
      box[0] = Math.min(box[0], u)
      box[1] = Math.min(box[1], v)
      box[2] = Math.max(box[2], u)
      box[3] = Math.max(box[3], v)
    }
  }
  const cropped = all.map((chart) => tightenCrop(chart, bounds[chart.id]))
  const pixels = new Uint8ClampedArray(size * size * 4)
  const vertexMap = new Map<number, number>()
  const pos: number[] = [],
    norm: number[] = [],
    tags: number[] = [],
    optics: number[] = [],
    uv: number[] = [],
    out = new Uint32Array(indices.length)
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2]
    const p = projections[selected[i / 3]]
    const chart = cropped[assigned[i / 3]]
    rasterize(p, a, b, c, chart, seams, size, pixels)
    for (let j = i; j < i + 3; j++) {
      const k = indices[j],
        key = k * slots + chart.id
      let v = vertexMap.get(key)
      if (v === undefined) {
        v = pos.length / 3
        vertexMap.set(key, v)
        tags.push(surface.fingerTags?.[k] ?? 0)
        for (let c = 0; c < 4; c++) optics.push(field[k * 4 + c])
        for (let d = k * 3; d < k * 3 + 3; d++) {
          pos.push(positions[d])
          norm.push(normals[d])
        }
        const u = 8 + ((p.u[k] - 8) / p.sx + p.left - chart.left) * chart.sx
        const t = 8 + ((p.v[k] - 8) / p.sy + p.top - chart.top) * chart.sy
        uv.push(((chart.offset % size) + u) / size, (Math.floor(chart.offset / size) + t) / size)
      }
      out[j] = v
    }
  }
  const scratch = pad(pixels, size)
  // With wider than 30° average spacing, neighbouring views offer
  // too little agreement to reliably refine unseen angles.
  if (cameras.length >= 12) fitRadiance(pixels, size, surface, out, uv, cameras)
  levelSeams(pixels, size, indices, out, uv, scratch)
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255
  return {
    positions: new Float32Array(pos),
    fingerTags: new Float32Array(tags),
    splat: new Float32Array(optics),
    viewChecks: projections.map((p) => p.check),
    normals: new Float32Array(norm),
    uv: new Float32Array(uv),
    indices: out,
    pixels,
    size
  }
}
