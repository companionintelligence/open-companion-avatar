import { Matrix4, Vector3 } from 'three'
import { distance, inside } from './navigation'

/**
 * A measured seat patch in a labelled mesh. Accept two adjacent level triangles forming a
 * usable convex quad. Never take a mesh's bounding box for a chair, or bridge gaps between
 * disconnected parts. Ignore dense scans rather than spending a frame searching them.
 */
export function meshSeat(mesh: XRMesh, pose: XRPose, floor: number) {
  const { vertices, indices } = mesh
  if (vertices.length > 12288 || indices.length > 24576) return
  const at = new Matrix4().fromArray(pose.transform.matrix)
  const points = new Map<number, Vector3>()
  const edges = new Map<number, number>()
  const size = vertices.length / 3
  let best: Vector3[] | undefined
  let width = 0.39
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const ids = [indices[i], indices[i + 1], indices[i + 2]]
    if (ids.some((id) => id >= size)) continue
    for (const id of ids)
      if (!points.has(id)) points.set(id, new Vector3().fromArray(vertices, id * 3).applyMatrix4(at))
    const ys = ids.map((id) => points.get(id)!.y)
    if (
      Math.min(...ys) < floor + 0.28 ||
      Math.max(...ys) > floor + 0.6 ||
      Math.max(...ys) - Math.min(...ys) > 0.02
    )
      continue
    for (let j = 0; j < 3; j++) {
      const a = ids[j],
        b = ids[(j + 1) % 3],
        c = ids[(j + 2) % 3]
      const d = edges.get(b * size + a)
      edges.set(a * size + b, c)
      if (d === undefined) continue
      const hull = [a, d, b, c].map((id) => points.get(id)!)
      const sides = hull.map((p, k) => distance(p, hull[(k + 1) % 4]))
      const shortest = Math.min(...sides)
      if (shortest <= width) continue
      const centre = { x: hull.reduce((s, p) => s + p.x, 0) / 4, z: hull.reduce((s, p) => s + p.z, 0) / 4 }
      if (!inside(centre, hull)) continue
      // A long thin sliver or a folded face is not a seat, even with four long edges.
      const turns = hull.map((p, k) => {
        const q = hull[(k + 1) % 4],
          r = hull[(k + 2) % 4]
        return ((q.x - p.x) * (r.z - q.z) - (q.z - p.z) * (r.x - q.x)) / (sides[k] * sides[(k + 1) % 4])
      })
      if (!turns.every((t) => t > 0.85) && !turns.every((t) => t < -0.85)) continue
      best = hull
      width = shortest
    }
  }
  return best
}
