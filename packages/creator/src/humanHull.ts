import { BufferGeometry, Float32BufferAttribute } from 'three'
import { distance, res, type View } from './humanMask'

// In close multi-camera captures the near foot projects lower than the far
// foot. Use the vertical parallax of the bottom strip while carving. Keep
// the frontal crop fixed as the reference for the rig. Heights are relative
// to the subject. The camera elevation and leading foot depth are estimates.
export function sampleHeight(view: View, x: number, y: number, z: number) {
  if (y >= 0.23 || view.focal <= 0.85 || view.c === 1) return y
  const depth = x * view.s + z * view.c
  return y + (0.23 - y) * view.focal * (0.11 - depth)
}

// A single front outline constrains the horizontal extent. Estimate only
// the missing depth from local section widths and plausible body thickness.
function thickness(view: View, x: number, y: number) {
  const pixel = Math.floor((x + 0.5) * res)
  const row = Math.floor(y * res) * view.stride
  let a = pixel,
    b = pixel
  while (a > 0 && view.field[row + a - 1] > 0) a--
  while (b < res && view.field[row + b + 1] > 0) b++
  const half = (1 + b - a) / 2
  const u = (pixel - (a + b) / 2) / half
  const depth = Math.min(half * 0.96, res * (y > 0.873 ? 0.065 : y > 0.46 ? 0.078 : y < 0.068 ? 0.063 : 0.047))
  return Math.max(0.2, depth * Math.sqrt(Math.max(0, 1 - u * u)))
}

// Surface nets on the intersection of oriented silhouette fields. No template
// mesh or copied topology. A vertex belongs to a cell crossing the boundary.
export function hull(views: View[], resolution = 208) {
  const n = Math.round(resolution / 4) * 4
  if (!views.length || !Number.isFinite(n) || n < 48 || n > 280) throw Error('Invalid surface resolution.')
  const w = n + 1,
    h = n + 3,
    d = n / 2 + 1,
    stride = w * h
  const field = new Float32Array(stride * d).fill(-4)
  const first = views[0]
  for (let y = 1; y <= n + 1; y++) {
    const v = Math.max(0.0001, Math.min(0.9999, (y - 1) / n))
    for (let x = 1; x < w - 1; x++) {
      const u = x / n - 0.5
      const front = distance(first, u, v, 0)
      if (front < -2 && !first.focal) continue
      const sparse = views.length < 6
      const depth = sparse ? thickness(first, u, v) : 0
      const armMix = Math.max(0, Math.min(1, (Math.abs(u) - 0.096) / 0.035, (0.82 - v) / 0.084, (v - 0.35) / 0.14))
      const footMix = Math.max(0, Math.min(1, (0.15 - v) / 0.067))
      const nose = first.points?.[0]
      const noseY = nose ? 1 - (nose.y * first.pixels.height - first.top) / first.span : 0.908
      const noseX = nose ? (nose.x * first.pixels.width - first.center) / first.span : 0
      const noseDepth = Math.exp(-(((u - noseX) / 0.01) ** 2 + ((v - noseY) / 0.018) ** 2)) * 0.011
      for (let z = 1; z < d - 1; z++) {
        const q = z / n - 0.25
        let val = Math.min(front, depth - Math.abs(q) * res)
        if (views.length > 1) {
          let firstMin = 50,
            secondMin = 50,
            thirdMin = 50
          for (let i = 1; i < views.length; i++) {
            const view = views[i]
            const dist = distance(view, u, sparse ? v : sampleHeight(view, u, v, q), q)
            if (dist < firstMin) {
              thirdMin = secondMin
              secondMin = firstMin
              firstMin = dist
            } else if (dist < secondMin) {
              thirdMin = secondMin
              secondMin = dist
            } else if (dist < thirdMin) thirdMin = dist
          }
          const frontal = first.focal ? distance(first, u, v, q) : front
          // Preserve the depth observed by the side cameras. A bad edge in
          // one cutout can sever a wrist and opposite legs may occlude one
          // another. Soften the intersection using the next tightest bounds
          // in those regions, with bounded slack in distance-field pixels.
          const robust = views.length < 13 ? secondMin : 0.55 * secondMin + 0.45 * thirdMin
          const core = 0.72 * firstMin + 0.28 * robust + 0.6
          const arm = Math.min(firstMin + 9, 0.85 * secondMin + 0.15 * firstMin + 0.9)
          const foot = Math.min(firstMin + 13, 0.87 * thirdMin + 0.13 * secondMin + 0.6)
          val = Math.min(
            frontal,
            views.length < 7 ? firstMin + 0.72 : core + armMix * (arm - core) + footMix * (foot - core)
          )
          // With just four or five views the side silhouettes alone cannot
          // reliably place overlapping hands. Retain the depth estimate here.
          const thin = Math.max(Math.min((Math.abs(u) - 0.112) / 0.046, (0.82 - v) / 0.056), (0.164 - v) / 0.08)
          if (sparse && thin > 0) {
            const foot = v < 0.14
            const center = foot ? 0.022 * Math.max(0, 1 - v / 0.1) : 0
            const palm = !foot && v < 0.565
            const radius = Math.min(depth * (palm ? 1.55 : 1.08), foot ? 0.046 * res : (palm ? 0.022 : 0.035) * res)
            const envelope = Math.min(front, radius * (foot && v < 0.063 ? 1.37 : 1) - Math.abs(q - center) * res)
            const factor = Math.min(0.955, thin)
            val = val * (1 - factor) + envelope * factor
          }
        }
        if (q > 0 && q < 0.1 && v > 0.83 && val > -6) val = Math.min(front, val + noseDepth * res)
        field[x + w * y + stride * z] = Math.max(-4, val)
      }
    }
  }
  const ids = new Int32Array(field.length).fill(-1),
    steps = [1, w, stride]
  const corners = [0, 1, w, 1 + w, stride, stride + 1, stride + w, stride + w + 1]
  const positions: number[] = [],
    faces: number[] = []
  const edges: number[][] = []
  for (let a = 0; a < 8; a++) for (let axis = 0; axis < 3; axis++) if (!(a & (1 << axis))) edges.push([a, axis])
  for (let z = 0; z < d - 1; z++)
    for (let y = 0; y < h - 1; y++)
      for (let x = 0; x < w - 1; x++) {
        const i = x + w * y + stride * z
        let code = 0
        for (let j = 0; j < 8; j++) if (field[i + corners[j]] > 0) code |= 1 << j
        if (!code || code === 255) continue
        let px = 0,
          py = 0,
          pz = 0,
          count = 0
        for (const [a, axis] of edges) {
          const b = a | (1 << axis)
          if (((code >> a) & 1) === ((code >> b) & 1)) continue
          const va = field[i + corners[a]],
            vb = field[i + corners[b]],
            t = va / (va - vb)
          px += (a & 1) + (axis === 0 ? t : 0)
          py += ((a >> 1) & 1) + (axis === 1 ? t : 0)
          pz += (a >> 2) + (axis === 2 ? t : 0)
          count++
        }
        const k = positions.length / 3
        ids[i] = k
        positions.push((x + px / count) / n - 0.5, (y - 1 + py / count) / n, (z + pz / count) / n - 0.25)
        for (let axis = 0; axis < 3; axis++) {
          if (field[i] > 0 === field[i + steps[axis]] > 0) continue
          const a = steps[(axis + 1) % 3],
            b = steps[(axis + 2) % 3]
          const u = ids[i - a],
            v = ids[i - a - b],
            r = ids[i - b]
          if (u < 0 || v < 0 || r < 0) continue
          if (field[i] > 0) faces.push(k, u, v, k, v, r)
          else faces.push(k, r, v, k, v, u)
        }
      }
  if (faces.length < 900) throw Error('The silhouettes do not overlap. Check the order, direction and pose.')
  // Remove disconnected dust, then relax staircase noise without erasing narrow joints.
  const count = positions.length / 3,
    link = Int32Array.from({ length: count }, (_, i) => i)
  function root(i: number) {
    while (link[i] !== i) {
      link[i] = link[link[i]]
      i = link[i]
    }
    return i
  }
  for (let i = 0; i < faces.length; i += 3) {
    const a = root(faces[i])
    link[root(faces[i + 1])] = a
    link[root(faces[i + 2])] = a
  }
  let main = 0
  const sizes = new Int32Array(count)
  for (let i = 0; i < count; i++) {
    const j = root(i)
    if (++sizes[j] > sizes[main]) main = j
  }
  if (sizes[main] < count * 0.48) throw Error('No continuous body. Try a steady turn with the whole person visible.')
  const map = new Int32Array(count).fill(-1)
  const pos = new Float32Array(3 * sizes[main])
  for (let i = 0, j = 0; i < count; i++)
    if (root(i) === main) {
      map[i] = j
      for (let k = 0; k < 3; k++) pos[3 * j + k] = positions[3 * i + k]
      j++
    }
  const triangles = faces.filter((i) => map[i] >= 0).map((i) => map[i])
  const tmp = new Float32Array(pos.length),
    weights = new Uint16Array(pos.length / 3)
  for (let pass = 0; pass < 5; pass++) {
    tmp.fill(0)
    weights.fill(0)
    for (let i = 0; i < triangles.length; i++) {
      const j = triangles[i],
        k = triangles[i % 3 === 2 ? i - 2 : i + 1]
      weights[j]++
      for (let a = 0; a < 3; a++) tmp[3 * j + a] += pos[3 * k + a]
    }
    for (let i = 0; i < pos.length; i++) pos[i] += 0.55 * (tmp[i] / Math.max(1, weights[(i / 3) | 0]) - pos[i])
  }
  const mesh = new BufferGeometry()
  mesh.setIndex(triangles)
  mesh.setAttribute('position', new Float32BufferAttribute(pos, 3))
  mesh.computeVertexNormals()
  return mesh
}
