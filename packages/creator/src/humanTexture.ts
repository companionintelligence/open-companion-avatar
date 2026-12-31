import {
  BufferGeometry,
  Float32BufferAttribute,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace
} from 'three'
import { blendCharts } from './humanSeams'
import { project, distance, type View } from './humanMask'
import { sampleHeight } from './humanHull'
import { corroborate, selectCharts } from './humanCharts'

// The atlas contains only foreground colour. Outside the surface, extend
// nearby texels into a gutter so filtering cannot reveal a room or bystander.
const detailSpan = 0.218
function atlas(
  views: View[],
  cols: number,
  rows: number,
  cells: Int32Array,
  uv: number[],
  bodyTiles: number,
  faces: ArrayLike<number>
) {
  const side = Math.min(1680, Math.floor(4096 / Math.max(cols, rows)))
  const width = side * cols,
    height = side * rows
  const rgba = new Uint8Array(width * height * 4)
  for (let tile = 0; tile < views.length; tile++) {
    const { alpha, pixels, span, top, center, scale: widthScale } = views[tile],
      w = pixels.width
    const origin = (tile % cols) * side + Math.floor(tile / cols) * side * width
    const margin = side * 0.025
    // A front-only capture has no observed rear. Fill the occipital
    // region from the crown band and nape, never a second copy of the face.
    const estimated = bodyTiles === 2 && tile === 1
    const zoom = tile >= bodyTiles ? detailSpan : 1
    const extended = new Int32Array(side * side).fill(-1)
    for (let y = 0; y < side; y++) {
      const level = (zoom * (y + 0.5 - margin)) / (side - 2 * margin)
      const crown = estimated && level < 0.156
      const sample = crown
        ? level < 0.119
          ? 0.022 + Math.abs(Math.sin(level * 49)) * 0.014
          : 0.138 + (level - 0.119) * 0.47
        : level
      const sy = Math.floor(sample * span + top)
      if (sy < 0 || sy >= pixels.height) continue
      for (let x = 0; x < side; x++) {
        const sx = Math.floor(
          (((x + 0.5 - side * 0.5) * widthScale * zoom) / (side - 2 * margin)) * (crown ? 0.6 : 1) + center
        )
        const p = sx + sy * w
        if (sx < 0 || sx >= w || !alpha[p]) continue
        const border = Math.max(1, Math.floor(span * 0.004))
        if (sy < top + span * 0.017 || sx < border || sx + border >= w) continue
        if (!alpha[p - border] || !alpha[p + border] || !alpha[p - border * w] || !alpha[p + border * w]) continue
        extended[x + y * side] = p
      }
    }
    const len = extended.length
    const best = new Uint16Array(len).fill(65535)
    for (let j = 0; j < len; j++) if (extended[j] >= 0) best[j] = 0
    for (let pass = 0; pass < 2; pass++) {
      const step = pass ? -1 : 1
      for (let k = 0; k < len; k++) {
        const i = pass ? len - k - 1 : k
        if (!best[i]) continue
        const prev = i - step
        if (i % side !== (pass ? side - 1 : 0) && best[prev] + 1 < best[i]) {
          best[i] = best[prev] + 1
          extended[i] = extended[prev]
        }
        const up = i - step * side
        if (up >= 0 && up < len && best[up] + 1 < best[i]) {
          best[i] = best[up] + 1
          extended[i] = extended[up]
        }
      }
    }
    const data = pixels.data
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        const p = extended[x + y * side] * 4,
          i = (origin + y * width + x) * 4
        if (best[x + y * side] < side * 0.072) {
          rgba[i] = data[p]
          rgba[i + 1] = data[p + 1]
          rgba[i + 2] = data[p + 2]
        }
        rgba[i + 3] = 255
      }
  }
  const seams = blendCharts(rgba, width, side, cells, views.length, uv, views.length > bodyTiles, faces, bodyTiles)
  const map = new DataTexture(rgba, width, height)
  map.colorSpace = SRGBColorSpace
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  map.name = 'Captured surface'
  return { map, seams }
}

// Depth buffers prevent projection through hands onto the torso and through
// the nose onto the far cheek. Select a single sharp source per face and
// regularize the choice across neighbours instead of averaging eyes or lips.
export function photograph(mesh: BufferGeometry, input: View[]) {
  const views = input.length === 1 ? [input[0], { ...input[0], c: -1 }] : input
  const pos = mesh.attributes.position,
    norm = mesh.attributes.normal
  const faces = mesh.index!.array
  const n = views.length,
    depthSize = 200
  const measured = n >= 6
  function level(view: View, x: number, y: number, z: number) {
    return measured ? sampleHeight(view, x, y, z) : y
  }
  const scores = new Float32Array(n * pos.count)
  const samples = measured ? new Uint8Array(scores.length * 4) : undefined
  for (let j = 0; j < n; j++) {
    const view = views[j],
      { c, s } = view
    const depth = new Float32Array(depthSize * depthSize).fill(-2)
    const cells = new Int32Array(pos.count)
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i)
      const col = Math.max(0, Math.min(depthSize - 1, Math.floor((project(view, x, z) + 0.5) * depthSize)))
      const row = Math.max(0, Math.min(depthSize - 1, Math.floor(level(view, x, y, z) * depthSize)))
      const id = col + row * depthSize
      cells[i] = id
      depth[id] = Math.max(depth[id], x * s + z * c)
    }
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i)
      let near = -1
      for (let row = -1; row <= 1; row++)
        for (let col = -1; col <= 1; col++) {
          const index = cells[i] + row * depthSize + col
          if (index >= 0 && index < depth.length) near = Math.max(near, depth[index])
        }
      const hidden = near - (x * s + z * c)
      const dot = norm.getX(i) * (s - x * view.focal) + norm.getZ(i) * (c - z * view.focal)
      const facing = z > 0 && y > 0.85 && Math.abs(x) < 0.057
      const nearLimb = (Math.abs(x) > 0.127 && y < 0.803) || y < 0.14
      // A frontal bias is useful on sparse turns. On a full turn, the
      // oblique photographs usually show arm and shoulder detail best.
      let priority = 0
      if (j === 0) {
        priority = measured ? (nearLimb ? 0.07 : 0.21) : nearLimb ? 1.21 : 0.28
        if (facing) priority = 0.56
      } else if (j === Math.floor(n / 2) && y < 0.88) {
        priority = measured ? (nearLimb ? 0.06 : 0.18) : nearLimb ? 1.06 : 0.3
      }
      // Avoid projecting visible hands onto occluded shirt panels.
      const sideTorso = Math.abs(x) < 0.131 && y > (measured ? 0.35 : 0.45) && y < 0.744 && Math.abs(c) < 0.42
      const sampleY = level(view, x, y, z)
      const edge = distance(view, x, sampleY, z)
      const score =
        dot -
        (sideTorso ? (measured ? 1.1 : 0.65) : 0) +
        priority -
        Math.max(0, Math.min(2.4, (hidden - 0.016) * 84)) +
        (measured ? Math.min(0, edge - 2) * 0.12 : Math.min(0, edge - 1) * 0.13)
      if (samples && dot > 0.28 && hidden < 0.019 && edge > 1 && !facing) {
        const px = Math.floor(view.center + project(view, x, z) * view.scale)
        const py = Math.floor(view.top + (1 - sampleY) * view.span)
        const offset = px + py * view.pixels.width
        if (px >= 0 && px < view.pixels.width && view.alpha[offset]) {
          const dst = 4 * (i * n + j)
          const data = view.pixels.data
          for (let k = 0; k < 3; k++) samples[dst + k] = data[offset * 4 + k]
          samples[dst + 3] = 1
        }
      }
      scores[i * n + j] = score
    }
  }
  if (samples) corroborate(scores, n, samples)
  const smooth = new Float32Array(scores.length),
    edges = new Uint16Array(pos.count)
  if (n > 1)
    for (let pass = 0; pass < 5; pass++) {
      smooth.fill(0)
      edges.fill(0)
      for (let f = 0; f < faces.length; f++) {
        const i = faces[f],
          k = faces[f % 3 === 2 ? f - 2 : f + 1]
        edges[i]++
        for (let j = 0; j < n; j++) smooth[i * n + j] += scores[k * n + j]
      }
      for (let i = 0; i < pos.count; i++)
        for (let j = 0; j < n; j++)
          scores[i * n + j] = scores[i * n + j] * 0.25 + (smooth[i * n + j] * 0.75) / Math.max(1, edges[i])
    }
  // Reserve the frontal portrait. Use empty atlas cells for additional head
  // crops, favouring cameras that actually supply the most head triangles.
  const cameras = selectCharts(faces, scores, n)
  const tiles = [...views]
  const portrait = new Int32Array(n).fill(-1)
  if (input[0].span >= 800) portrait[0] = tiles.push(views[0]) - 1
  const cols = Math.ceil(Math.sqrt(tiles.length)),
    rows = Math.ceil(tiles.length / cols)
  if (measured && tiles.length < cols * rows) {
    const area = new Uint32Array(n)
    for (let f = 0; f < faces.length; f += 3) if (pos.getY(faces[f]) >= 0.85) area[cameras[f / 3]]++
    const ranked = views.map((_, i) => i).sort((a, b) => area[b] - area[a])
    for (const i of ranked) {
      if (tiles.length >= cols * rows) break
      if (area[i] && portrait[i] < 0 && views[i].span > 4096 / cols) portrait[i] = tiles.push(views[i]) - 1
    }
  }
  const xyz: number[] = [],
    normal: number[] = [],
    uv: number[] = [],
    triangles: number[] = []
  const cells = new Int32Array(pos.count * tiles.length).fill(-1)
  for (let f = 0; f < faces.length; f += 3) {
    let camera = cameras[f / 3]
    const v = views[camera]
    let zoom = 1
    if (portrait[camera] >= 0) {
      let inside = true
      for (let j = 0; j < 3; j++) {
        const i = faces[f + j]
        if (pos.getY(i) < 0.838 || Math.abs(project(v, pos.getX(i), pos.getZ(i))) > 0.102) inside = false
      }
      if (inside) {
        camera = portrait[camera]
        zoom = detailSpan
      }
    }
    for (let k = 0; k < 3; k++) {
      const id = faces[f + k],
        key = id * tiles.length + camera
      if (cells[key] < 0) {
        cells[key] = xyz.length / 3
        const x = pos.getX(id),
          y = pos.getY(id),
          z = pos.getZ(id)
        xyz.push(x, y, z)
        normal.push(norm.getX(id), norm.getY(id), norm.getZ(id))
        uv.push(
          ((camera % cols) + 0.5 + 0.95 * Math.max(-0.5, Math.min(0.5, project(v, x, z) / zoom))) / cols,
          (Math.floor(camera / cols) + 0.025 + 0.95 * Math.max(0, Math.min(1, (1 - level(v, x, y, z)) / zoom))) / rows
        )
      }
      triangles.push(cells[key])
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(xyz, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setIndex(triangles)
  return { geometry, ...atlas(tiles, cols, rows, cells, uv, n, faces) }
}
