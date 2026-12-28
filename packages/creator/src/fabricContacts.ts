import { Triangle, Vector3 } from 'three'

export type ContactStats = {
  vertexFace: number
  edgeEdge: number
  body: number
  steps: number
}
export type Endpoint = [number, number]

function box(a: number, b = -1, c = -1) {
  return { a, b, c, x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0 }
}
type Box = ReturnType<typeof box>
const unit = (x: number) => Math.min(1, Math.max(0, x))

// One copy of each undirected edge. The pair opposite each internal edge
// supplies a low-stiffness cross-brace for bending.
export function topology(faces: ArrayLike<number>, count: number) {
  const edges: Endpoint[] = [],
    braces: Endpoint[] = []
  const other = new Map<number, number>()
  for (let i = 0; i < faces.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = faces[i + j],
        b = faces[i + ((j + 1) % 3)],
        c = faces[i + ((j + 2) % 3)]
      const key = Math.min(a, b) * count + Math.max(a, b)
      const twin = other.get(key)
      if (twin === undefined) {
        edges.push([a, b])
        other.set(key, c)
      } else if (c !== twin) braces.push([twin, c])
    }
  }
  return { edges, braces }
}

// Sweep and prune over both ends of the substep. Linear trajectories stay
// inside this AABB even if the surfaces finish well past each other.
function bounds(items: Box[], before: Vector3[], after: Vector3[]) {
  for (const b of items) {
    const s = before[b.a],
      e = after[b.a]
    b.x0 = Math.min(s.x, e.x)
    b.x1 = Math.max(s.x, e.x)
    b.y0 = Math.min(s.y, e.y)
    b.y1 = Math.max(s.y, e.y)
    b.z0 = Math.min(s.z, e.z)
    b.z1 = Math.max(s.z, e.z)
    for (let slot = 1; slot <= 2; slot++) {
      const k = slot === 1 ? b.b : b.c
      if (k < 0) break
      const p = before[k],
        q = after[k]
      b.x0 = Math.min(b.x0, p.x, q.x)
      b.x1 = Math.max(b.x1, p.x, q.x)
      b.y0 = Math.min(b.y0, p.y, q.y)
      b.y1 = Math.max(b.y1, p.y, q.y)
      b.z0 = Math.min(b.z0, p.z, q.z)
      b.z1 = Math.max(b.z1, p.z, q.z)
    }
  }
  items.sort((a, b) => a.y0 - b.y0)
}

export function surfaceContacts(faces: ArrayLike<number>, count: number, edges: Endpoint[]) {
  const pointFaces: Box[] = [],
    segments: Box[] = []
  for (let a = 0; a < count; a++) pointFaces.push(box(a))
  for (let i = 0; i < faces.length; i += 3) pointFaces.push(box(faces[i], faces[i + 1], faces[i + 2]))
  for (const [a, b] of edges) segments.push(box(a, b))

  // The four coefficients are signed barycentric weights. Their sum is zero
  // and the sum of the positive weights is one. The contact projects all four
  // vertices, preserving pinned vertices and the momentum of a free pair.
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    d = new Vector3()
  const u = new Vector3(),
    v = new Vector3(),
    delta = new Vector3(),
    normal = new Vector3()
  const bary = new Vector3(),
    closest = new Vector3()
  const triangle = new Triangle(b, c, d)
  let wa = 0,
    wb = 0,
    wc = 0,
    wd = 0
  function edgeWeights() {
    u.subVectors(b, a)
    v.subVectors(d, c)
    delta.subVectors(a, c)
    const uu = u.lengthSq(),
      vv = v.lengthSq(),
      uv = u.dot(v),
      du = delta.dot(u),
      dv = delta.dot(v)
    // Minimise the squared gap on [0,1]^2. If one closest point is
    // clamped to its end, minimise again along the opposite segment.
    const det = uu * vv - uv * uv
    let s = det > 1e-12 * uu * vv ? unit((uv * dv - vv * du) / det) : 0
    let t = vv ? (dv + s * uv) / vv : 0
    if (t <= 0 || t >= 1 || !vv) {
      t = unit(t)
      s = uu ? unit((t * uv - du) / uu) : 0
    }
    wa = 1 - s
    wb = s
    wc = t - 1
    wd = -t
    normal.copy(delta).addScaledVector(u, s).addScaledVector(v, -t)
  }
  function faceWeights() {
    triangle.closestPointToPoint(a, closest)
    if (!triangle.getBarycoord(closest, bary)) return false
    wa = 1
    wb = -bary.x
    wc = -bary.y
    wd = -bary.z
    normal.subVectors(a, closest)
    return true
  }
  let initial: Vector3[], predicted: Vector3[], mass: Uint8Array, margin: number
  function hit(i: number, j: number, k: number, l: number, ee: boolean) {
    if (!(mass[i] || mass[j] || mass[k] || mass[l])) return false
    let time = 0
    for (let iter = 0; iter < 20; iter++) {
      a.lerpVectors(initial[i], predicted[i], time)
      b.lerpVectors(initial[j], predicted[j], time)
      c.lerpVectors(initial[k], predicted[k], time)
      d.lerpVectors(initial[l], predicted[l], time)
      if (ee) edgeWeights()
      else if (!faceWeights()) return false
      const distance = normal.length()
      if (distance < 1e-10) {
        if (ee) normal.crossVectors(u, v).normalize()
        else triangle.getNormal(normal)
        if (!normal.lengthSq()) normal.set(0, 0, 1)
      } else normal.multiplyScalar(1 / distance)
      if (distance <= margin + 1e-6) {
        const finalGap =
          wa * normal.dot(predicted[i]) +
          wb * normal.dot(predicted[j]) +
          wc * normal.dot(predicted[k]) +
          wd * normal.dot(predicted[l])
        const penetration = margin - finalGap
        const denom = wa * wa * mass[i] + wb * wb * mass[j] + wc * wc * mass[k] + wd * wd * mass[l]
        if (penetration <= 1e-8 || denom < 1e-10) return false
        // Contacts almost entirely carried by kinematic anchors can have
        // arbitrarily little effective mass. Bound the impulse in that case.
        const push = penetration / Math.max(denom, 0.015)
        predicted[i].addScaledVector(normal, push * wa * mass[i])
        predicted[j].addScaledVector(normal, push * wb * mass[j])
        predicted[k].addScaledVector(normal, push * wc * mass[k])
        predicted[l].addScaledVector(normal, push * wd * mass[l])
        return true
      }
      if (time >= 1) return false
      // Conservative advancement. At the closest pair, n separates the two
      // convex primitives. The maximum closing speed along n bounds how soon
      // any pair of points can reach the contact shell, even during rotation.
      const si = normal.dot(predicted[i]) - normal.dot(initial[i])
      const sj = normal.dot(predicted[j]) - normal.dot(initial[j])
      const sk = normal.dot(predicted[k]) - normal.dot(initial[k])
      const sl = normal.dot(predicted[l]) - normal.dot(initial[l])
      const closing = ee ? Math.max(sk, sl) - Math.min(si, sj) : Math.max(sj, sk, sl) - si
      if (closing <= 0) return false
      time += (distance - margin) / closing
      if (time > 1) return false
      if (iter === 18) time = 1
    }
    return false
  }
  function sweep(items: Box[], ee: boolean) {
    bounds(items, initial, predicted)
    let found = 0
    for (let i = 0; i < items.length; i++) {
      const x = items[i]
      for (let j = i + 1; j < items.length; j++) {
        const y = items[j]
        if (y.y0 > x.y1 + margin) break
        if (y.x0 > x.x1 + margin || x.x0 > y.x1 + margin || y.z0 > x.z1 + margin || x.z0 > y.z1 + margin)
          continue
        if (ee) {
          // Only shared endpoints are incident. Edges from adjacent
          // triangles may still meet across a fold.
          if (x.a === y.a || x.b === y.a || x.a === y.b || x.b === y.b) continue
          if (hit(x.a, x.b, y.a, y.b, true)) found++
        } else {
          const pointX = x.b < 0,
            pointY = y.b < 0
          if (pointX === pointY) continue
          const p = x.b < 0 ? x.a : y.a,
            f = x.b < 0 ? y : x
          if (p === f.a || p === f.b || p === f.c) continue
          if (hit(p, f.a, f.b, f.c, false)) found++
        }
      }
    }
    return found
  }
  return (before: Vector3[], after: Vector3[], free: Uint8Array, thickness: number, stats: ContactStats) => {
    initial = before
    predicted = after
    mass = free
    margin = thickness
    const vf = sweep(pointFaces, false),
      ee = sweep(segments, true)
    stats.vertexFace += vf
    stats.edgeEdge += ee
    return vf + ee
  }
}
