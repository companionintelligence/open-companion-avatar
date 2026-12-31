import { stabilize } from './scanAlign'
// Cameras orbit a stationary subject. The first frame faces +Z, anatomical
// left is +X. Scale is arbitrary without a ruler, so normalise to 1.78 m.
export type Frame = {
  width: number
  height: number
  pose: { x: number; y: number; z: number; visibility: number }[]
  mask: Uint8Array
  pixels: Uint8ClampedArray
  face?: import('./scanFace').DepthPoint[]
  portrait?: import('./scanPortrait').Portrait
  details?: import('./scanPortrait').Portrait[]
  hair?: { x: number; y: number; width: number; confidence: Uint8Array }
}
export type Camera = Frame & {
  cx: number
  cy: number
  scale: number
  distance: number
  moving?: boolean
  verticalScale?: number
  cos: number
  sin: number
}
const median = (x: number[]) => x.sort((a, b) => a - b)[x.length >> 1]
function bounds({ width: w, height: h, mask }: Frame, index: number) {
  let top = h,
    bottom = 0,
    left = w,
    right = 0
  for (let y = 0; y < h; y++) {
    let count = 0,
      lo = w,
      hi = 0
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        count++
        lo = Math.min(lo, x)
        hi = x
      }
    if (count < w * 0.009) continue
    top = Math.min(top, y)
    bottom = y
    left = Math.min(left, lo)
    right = Math.max(right, hi)
  }
  if (top < 1 || bottom >= h - 1 || left < 1 || right >= w - 1 || bottom - top < h * 0.44)
    throw new Error(
      'View ' +
        (index + 1) +
        ' looks cropped or too distant. Keep the entire person in frame, including hands and feet.'
    )
  // Median of the torso's horizontal centre. Use the central run only, so
  // detaching a hand from the side doesn't drag the camera out of alignment.
  const centers: number[] = []
  for (let y = Math.floor(0.64 * top + 0.36 * bottom); y < 0.52 * top + 0.48 * bottom; y++) {
    let best = 0,
      center = 0,
      start = 0
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) start = x + 1
      else if (x - start > best) {
        best = x - start
        center = (x + start) / 2
      }
    }
    if (best > 0) centers.push(center)
  }
  if (!centers.length) throw new Error('Missing torso in view ' + (index + 1) + '.')
  return { cx: median(centers), cy: (top + bottom) / 2, scale: (bottom - top + 1) / 1.78 }
}

// In the stacked rig the feet are below the lowest row. Continue the
// projection from that lens (roughly 45 cm below the normalized waist)
// instead of extrapolating the orthographic portion through the soles.
export function projectDown(down: number, focal: number, vertical?: number) {
  return vertical === undefined ? down * focal : down * vertical + Math.max(0, down - 0.45) * (focal - vertical)
}

function triangulate(cameras: Camera[], joint: number) {
  // Solve perspective reprojection equations, progressively discounting
  // occluded landmarks and large residuals from landmark detector flips.
  let x = 0,
    z = 0
  for (let pass = 0; pass < 4; pass++) {
    let aa = 0,
      ab = 0,
      bb = 0,
      ac = 0,
      bc = 0
    for (const { pose, cos, sin, cx, scale, distance } of cameras) {
      const p = pose[joint],
        u = (p.x - cx) / scale
      const a = cos + (u * sin) / distance,
        b = -sin + (u * cos) / distance
      const weight = Math.max(0.04, p.visibility) ** 2 / (pass ? 1 + ((a * x + b * z - u) / 0.035) ** 2 : 1)
      aa += a * a * weight
      ab += a * b * weight
      bb += b * b * weight
      ac += a * u * weight
      bc += b * u * weight
    }
    const det = aa * bb - ab * ab
    x = (bb * ac - ab * bc) / det
    z = (aa * bc - ab * ac) / det
  }
  const y = median(
    cameras.map(({ pose, cy, scale, cos, sin, distance, verticalScale }) => {
      const f = scale / (1 - (sin * x + cos * z) / distance)
      const top = (pose[joint].y - cy) / (verticalScale ?? f)
      return 0.89 - (verticalScale && top > 0.45 ? 0.45 + ((top - 0.45) * verticalScale) / f : top)
    })
  )
  return [x, y, z]
}

// Compare reprojections of each bilateral span. A camera pan moves both
// sides together, whereas a change of yaw alters their separation. Correct
// only views with strong, independent evidence of uneven angular speed.
function refineOrbit(cameras: Camera[], joints: number[][]) {
  const limit = Math.min(0.24, 2.5 / cameras.length)
  for (let i = 1; i < cameras.length; i++) {
    const camera = cameras[i]
    const { pose, cos, sin, scale, distance } = camera
    const angle = Math.atan2(sin, cos)
    const offsets: number[] = []
    for (const j of [11, 13, 15, 23, 25, 27]) {
      if (Math.min(pose[j].visibility, pose[j + 1].visibility) < 0.48) continue
      const dx = (pose[j].x - pose[j + 1].x) / scale
      const span = (a: number) => {
        const c = Math.cos(a),
          s = Math.sin(a)
        const project = ([x, , z]: number[]) => (x * c - z * s) / (1 - (s * x + c * z) / distance)
        return project(joints[j]) - project(joints[j + 1])
      }
      const derivative = (span(angle + 0.01) - span(angle - 0.01)) / 0.02
      if (Math.abs(derivative) < 0.16) continue
      const correction = (dx - span(angle)) / derivative
      if (Math.abs(correction) < 0.36) offsets.push(correction)
    }
    if (offsets.length < 3) continue
    const correction = median(offsets)
    if (Math.abs(correction) < 0.06 || offsets.filter((x) => Math.abs(x - correction) < 0.048).length < 3) continue
    const yaw = angle + Math.min(limit, Math.max(-limit, correction))
    camera.cos = Math.cos(yaw)
    camera.sin = Math.sin(yaw)
  }
}

// A person turning in front of a fixed lens tends to step in bursts. The
// separation of shoulders, elbows and wrists follows the cosine of yaw.
// Only override a uniform orbit when this disagrees across multiple views.
function trackTurn(cameras: Camera[]) {
  const spans = [11, 13, 15].map((j) => {
    const widths = cameras.map(({ pose, scale }) => (pose[j].x - pose[j + 1].x) / scale)
    const peak = median(
      widths
        .map(Math.abs)
        .sort((a, b) => b - a)
        .slice(0, 3)
    )
    return widths.map((w, i) =>
      Math.min(cameras[i].pose[j].visibility, cameras[i].pose[j + 1].visibility) > 0.32 && peak > 0.13 ? w / peak : NaN
    )
  })
  const observed = cameras.map((c, i) => {
    const rates = spans.map((s) => s[i]).filter(Number.isFinite)
    if (!rates.length) return c.cos
    // Wrist span changes most in pixels and is more stable near profile.
    return Math.max(
      -1,
      Math.min(1, Number.isFinite(spans[2][i]) ? (median(rates) + 2 * spans[2][i]) / 3 : median(rates))
    )
  })
  const error = cameras.map((c, i) => Math.abs(c.cos - observed[i]))
  if (error.filter((e) => e > 0.15).length < cameras.length * 0.28) return false
  for (const [i, c] of cameras.entries()) {
    c.moving = true
    if (!i) continue
    const angle = Math.atan2(c.sin, c.cos)
    const heading = Math.acos(observed[i])
    // The depth ordering resolves the front/back extrema where cos is flat.
    const depth = c.pose[12].z - c.pose[11].z
    const sign = Math.sign(Math.abs(c.sin) < 0.45 && Math.abs(depth) > c.scale * 0.13 ? depth : c.sin)
    const delta = Math.atan2(Math.sin(sign * heading - angle), Math.cos(sign * heading - angle))
    const a = angle + Math.min(0.82, Math.max(-0.82, delta))
    c.cos = Math.cos(a)
    c.sin = Math.sin(a)
  }
  return true
}

export function calibrate(frames: Frame[], distance: number) {
  const n = frames.length
  if (n < 8 || n > 24) throw new Error('Use 8 to 24 views covering one complete turn.')
  const measured = frames.map(bounds)
  const step = (2 * Math.PI) / n
  const dx = frames.map(({ pose }, i) => (pose[11].x - pose[12].x) / measured[i].scale)
  const dz = frames.map(({ pose }, i) => (pose[12].z - pose[11].z) / measured[i].scale)
  const orbit = dz.reduce((sum, z, i) => sum + Math.sin(i * step) * z, 0) / n
  const correlation = dx.reduce((sum, x, i) => sum + Math.cos(i * step) * x, 0) / n
  if (dx[0] < 0.12 || Math.min(...dx) > -0.13 || Math.abs(orbit) < 0.06 || correlation < 0.08)
    throw new Error(
      'Start facing the camera and cover both sides and the back in one steady turn. Check the file order.'
    )
  const cx = median(measured.map((m) => m.cx)),
    cy = median(measured.map((m) => m.cy)),
    scale = median(measured.map((m) => m.scale))
  const cameras: Camera[] = frames.map((frame, i) => {
    const angle = i * step * Math.sign(orbit)
    const m = measured[i]
    // Prefer a stable optical axis when the camera stays centred. The
    // nearest foot makes per-frame silhouette height slightly view dependent.
    const blend = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.abs(b - a) / t)
    return {
      ...frame,
      cos: Math.cos(angle),
      sin: Math.sin(angle),
      distance,
      scale: blend(scale, m.scale, 0.12 * scale),
      cx: blend(cx, m.cx, 0.07 * scale),
      cy: blend(cy, m.cy, 0.08 * scale)
    }
  })
  const measure = () => Array.from({ length: 33 }, (_, j) => triangulate(cameras, j))
  // The calibrated multi-height rig uses horizontal perspective, with
  // vertically rectified strips from the nearest row (prepare-scan.py).
  if (distance === 1.3) {
    for (const c of cameras) {
      c.verticalScale = scale
      c.scale = scale * 0.935
      c.cx = c.width / 2
      c.cy = cy
    }
  } else if (trackTurn(cameras)) {
    for (const [i, c] of cameras.entries()) c.cx = measured[i].cx
  } else refineOrbit(cameras, measure())
  const joints = measure()
  if (cameras[0].moving) stabilize(cameras, joints)
  return { cameras, joints }
}

// A connected torso alone can pass the component test when several
// duplicate frames have carved away the hands. Check against the first
// image independently of the triangulation, which shares the same errors.
export function validateLimbs({ positions }: Surface, front: Camera) {
  const { pose, scale, distance, cx, cy } = front
  for (const joint of [15, 16, 27, 28]) {
    const p = pose[joint]
    let best = Infinity
    for (let i = 0; i < positions.length; i += 3) {
      const f = scale / (1 - positions[i + 2] / distance)
      const dx = cx + positions[i] * f - p.x,
        dy = cy + projectDown(0.89 - positions[i + 1], f, front.verticalScale) - p.y
      best = Math.min(best, dx * dx + dy * dy)
    }
    if (best > (0.077 * scale) ** 2)
      throw new Error(
        'Lost a ' +
          (joint < 17 ? 'wrist' : 'foot') +
          ' during reconstruction. Use an evenly spaced turn with arms and feet apart.'
      )
  }
}

// Signed chamfer distance in metres allows sub-voxel crossings and robust
// fusion of inconsistent silhouettes. The texture pass keeps the full mask.
function field(camera: Camera) {
  const { width, height, scale, cx, cy } = camera
  const mask = camera.mask.slice()
  // A shoulder seam or a shadow can cut the matte in two at the throat.
  // Close short horizontal holes for geometry only. Never sample a filled
  // pixel for colour. Retain the arm openings and the actual outer profile.
  const x0 = Math.max(0, Math.floor(cx - 0.17 * scale)),
    x1 = Math.min(width, cx + 0.17 * scale)
  for (let y = Math.max(0, Math.floor(cy - 0.83 * scale)); y < Math.min(height, cy - 0.45 * scale); y++) {
    let last = -1
    for (let x = x0; x < x1; x++) {
      const i = y * width + x
      if (!mask[i]) continue
      if (last >= 0 && i > last + 1 && i - last <= 0.077 * scale) mask.fill(1, last + 1, i)
      last = i
    }
  }
  const stride = Math.max(1, Math.round(scale / 285))
  const w = Math.floor(width / stride),
    h = Math.floor(height / stride)
  const d = new Float32Array(w * h)
  const input = (i: number) => mask[(i % w) * stride + Math.floor(i / w) * stride * width]
  for (let i = 0; i < d.length; i++) {
    const edge = i < w || i % w === 0 || input(i) !== input(i - 1) || input(i) !== input(i - w)
    d[i] = edge ? 0.5 : Math.min(d[i - 1] + 1, d[i - w] + 1, d[i - w - 1] + 1.414, d[i - w + 1] + 1.414)
  }
  for (let i = d.length - w - 2; i >= 0; i--)
    d[i] = Math.min(d[i], d[i + 1] + 1, d[i + w] + 1, d[i + w + 1] + 1.414, d[i + w - 1] + 1.414)
  for (let i = 0; i < d.length; i++) d[i] *= ((input(i) ? 1 : -1) * stride) / scale
  return {
    d,
    w,
    h,
    scale: scale / stride,
    cx: cx / stride,
    cy: cy / stride,
    cos: camera.cos,
    sin: camera.sin,
    distance: camera.distance,
    verticalScale: camera.verticalScale && camera.verticalScale / stride
  }
}

export type Surface = { positions: Float32Array; indices: Uint32Array; fingerTags?: Float32Array }
export function carve(cameras: Camera[], pitch = 0.008): Surface {
  const views = cameras.map(field)
  const moving = cameras[0].moving && views.length >= 12
  const stack = !!cameras[0].verticalScale
  const nx = Math.ceil(2 / pitch) + 1,
    ny = Math.ceil(1.98 / pitch) + 1,
    nz = Math.ceil(0.96 / pitch) + 1
  const layer = nx * ny
  const values = new Float32Array(layer * nz).fill(-pitch * 3)
  for (let k = 1; k < nz - 1; k++) {
    const z = k * pitch - 0.48
    for (let i = 1; i < nx - 1; i++) {
      const x = i * pitch - 1
      const columns = views.map(({ sin, cos, scale, distance, cx }) => {
        const f = scale / (1 - (sin * x + cos * z) / distance)
        return { u: Math.round(cx + f * (x * cos - z * sin)), f }
      })
      for (let j = 1; j < ny - 1; j++) {
        const y = 0.99 - j * pitch
        let first = 1,
          second = 1,
          third = 1,
          fourth = 1,
          front = 1
        for (let v = 0; v < views.length; v++) {
          const view = views[v],
            { u, f } = columns[v]
          const row = Math.round(view.cy + projectDown(y, f, view.verticalScale))
          const d = u >= 0 && u < view.w && row >= 0 && row < view.h ? view.d[row * view.w + u] : -0.2
          if (!v) front = d
          if (d < second) {
            fourth = third
            third = second
            second = Math.max(first, d)
            first = Math.min(first, d)
          } else if (d < third) {
            fourth = third
            third = d
          } else if (d < fourth) fourth = d
          if ((moving || stack ? fourth : second) < -0.03) break
        }
        // Limit the influence of a single clipped silhouette, e.g. a missed
        // fingertip on one oblique view. Keep the narrow arm/torso openings.
        // A stepping foot or occluded arm can disagree across a few
        // profiles. Keep the first silhouette as a constraint on width.
        const limb = Math.abs(x) > 0.23 || y > 0.08
        // The lowest camera in a stack looks down onto the feet. The
        // apparent sole height varies with depth and cannot be recovered
        // from a horizontal tangent plane alone. Trim oblique outliers.
        const stackField =
          y > 0.68 && views.length >= 12
            ? third
            : views.length >= 12
              ? second
              : first + 0.65 * Math.min(0.04, second - first)
        values[k * layer + j * nx + i] = stack
          ? Math.min(front + 0.008, stackField) + 0.001
          : moving
            ? Math.min(front + 0.005, limb ? fourth : second + 0.6 * Math.min(0.02, third - second)) + 0.001
            : first + 0.55 * Math.min(0.024, second - first) + 0.001
      }
    }
  }
  // Suppress single-view ridges on clothing and shoulder junctions
  // before meshing. Leave the face, soles and separated limbs intact.
  const scratch = new Float32Array(nx * 2 + ny * 2 + nz * 2)
  const x0 = Math.max(2, Math.round(0.27 / pitch)),
    x1 = nx - x0
  const y0 = Math.max(2, Math.round(0.25 / pitch)),
    y1 = Math.min(ny - 2, Math.round(1.735 / pitch))
  const smooth = (start: number, end: number, base: number, step: number) => {
    for (let i = start - 2; i < end + 2; i++) {
      const value = values[base + i * step]
      scratch[i] = Math.max(-0.018, Math.min(0.018, value))
    }
    for (let i = start; i < end; i++) {
      const k = base + i * step
      const t = Math.max(0, Math.min(1, (i - start) / 3, (end - 1 - i) / 3))
      const mean = (scratch[i - 2] + scratch[i + 2] + 4 * (scratch[i - 1] + scratch[i + 1]) + 6 * scratch[i]) / 16
      const dy = (Math.floor(k / nx) % ny) * pitch
      const strength = 0.66 + 0.34 * Math.max(0, Math.min(1, (dy - 1.32) / 0.095))
      values[k] += t * strength * (mean - values[k])
    }
  }
  for (let z = 2; z < nz - 2; z++) {
    for (let x = x0; x < x1; x++) smooth(y0, y1, z * layer + x, nx)
    for (let y = y0; y < y1; y++) smooth(x0, x1, z * layer + y * nx, 1)
  }
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) smooth(2, nz - 2, y * nx + x, layer)
  // Surface nets. Each straddling cell owns one vertex at the mean of its
  // edge intersections. Every sign-changing grid edge owns one outward quad.
  const cell = new Int32Array(values.length).fill(-1)
  const positions: number[] = [],
    indices: number[] = []
  const steps = [1, nx, layer]
  const corners = [0, 1, nx, nx + 1, layer, layer + 1, layer + nx, layer + nx + 1]
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const at = k * layer + j * nx + i,
          positive = values[at] > 0
        let corner = 1
        while (corner < 8 && values[at + corners[corner]] > 0 === positive) corner++
        if (corner === 8) continue
        const sum = [0, 0, 0]
        let count = 0
        for (let a = 0; a < 3; a++)
          for (let b = 0; b < 8; b++) {
            if (b & (1 << a)) continue
            const p = at + corners[b],
              start = values[p],
              end = values[p + steps[a]]
            if (start > 0 === end > 0) continue
            sum[0] += b & 1
            sum[1] += (b >> 1) & 1
            sum[2] += (b >> 2) & 1
            sum[a] += start / (start - end)
            count++
          }
        const v = (cell[at] = positions.length / 3)
        positions.push(
          (i + sum[0] / count) * pitch - 1,
          (j + sum[1] / count) * pitch - 0.1,
          (k + sum[2] / count) * pitch - 0.48
        )
        for (let a = 0; a < 3; a++) {
          if (values[at + steps[a]] > 0 === positive) continue
          const b = steps[(a + (positive ? 1 : 2)) % 3],
            c = steps[(a + (positive ? 2 : 1)) % 3]
          indices.push(v, cell[at - b], cell[at - b - c], v, cell[at - b - c], cell[at - c])
        }
      }
  return clean(positions, indices)
}

function clean(xyz: number[], triangles: number[]) {
  const n = xyz.length / 3
  const parent = new Int32Array(n).fill(-1)
  function find(i: number) {
    while (parent[i] >= 0) i = parent[i]
    return i
  }
  for (let i = 0; i < triangles.length; i++) {
    let a = find(triangles[i]),
      b = find(triangles[i % 3 === 2 ? i - 2 : i + 1])
    if (a === b) continue
    if (parent[a] > parent[b]) [a, b] = [b, a]
    parent[a] += parent[b]
    parent[b] = a
  }
  const largest = parent.indexOf(parent.reduce((a, b) => Math.min(a, b), 0))
  if (largest < 0 || -parent[largest] < 500 || -parent[largest] < 0.8 * n)
    throw new Error('The views do not form a connected body. Hold the pose and keep distance and turn speed constant.')
  const positions = new Float32Array(-parent[largest] * 3)
  const map = new Int32Array(n).fill(-1)
  for (let i = 0, k = 0; i < n; i++)
    if (find(i) === largest) {
      map[i] = k++
      positions.set(xyz.slice(i * 3, i * 3 + 3), map[i] * 3)
    }
  const indices = Uint32Array.from(
    triangles.filter((i) => map[i] >= 0),
    (i) => map[i]
  )
  const sums = new Float32Array(positions.length),
    degree = new Uint16Array(positions.length / 3)
  for (const t of [0.56, 0.5, 0.53, -0.45, 0.5, -0.4]) {
    sums.fill(0)
    degree.fill(0)
    for (let i = 0; i < indices.length; i++) {
      const a = indices[i],
        b = indices[i % 3 === 2 ? i - 2 : i + 1]
      degree[a]++
      for (let d = 0; d < 3; d++) sums[a * 3 + d] += positions[b * 3 + d]
    }
    for (let i = 0; i < positions.length; i++) positions[i] += t * (sums[i] / degree[Math.floor(i / 3)] - positions[i])
  }
  return { positions, indices }
}
