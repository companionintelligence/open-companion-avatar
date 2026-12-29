import type { Plan, Point } from '../../services/memory/guideChannel'

// Interior viewpoints from the widest interval at several heights of each outline.
// These are camera locations in the sketch, not a claim of traversable space.
export function viewpoints(plan: Plan): Point[] {
  const result: Point[] = []
  for (const path of plan.outlines) {
    const values = path.map((p) => p[1])
    const bottom = Math.min(...values),
      top = Math.max(...values)
    for (const t of [0.5, 0.26, 0.74]) {
      const y = bottom + (top - bottom) * t
      const xs: number[] = []
      path.forEach(([x1, y1], i) => {
        const [x2, y2] = path[(i + 1) % path.length]
        if (y1 > y !== y2 > y) xs.push(x1 + ((x2 - x1) * (y - y1)) / (y2 - y1))
      })
      xs.sort((a, b) => a - b)
      let width = 0,
        mid = 0
      for (let i = 1; i < xs.length; i += 2)
        if (xs[i] - xs[i - 1] > width) {
          width = xs[i] - xs[i - 1]
          mid = (xs[i] + xs[i - 1]) / 2
        }
      if (width > 0.01) result.push([mid, y])
    }
  }
  return result
}

type V = [number, number, number]
// Near-plane clipping keeps a wall that spans the camera from flipping across the view.
export function project(vertices: V[]) {
  const near = 0.08
  const points: V[] = []
  for (const [i, v] of vertices.entries()) {
    const q = vertices[(i + 1) % vertices.length]
    if (v[2] >= near) points.push(v)
    if (v[2] >= near !== q[2] >= near) {
      const mix = (near - v[2]) / (q[2] - v[2])
      points.push([v[0] + (q[0] - v[0]) * mix, v[1] + (q[1] - v[1]) * mix, near])
    }
  }
  return points.map(([x, y, z]) => [250 + (200 * x) / z, 122 - (200 * y) / z].join(',')).join(' ')
}
