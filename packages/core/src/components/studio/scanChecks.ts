import type { Camera } from './scanSurface'

export type ViewCheck = { angle: number; overlap: number }

// Compare the triangulated body against the registered silhouette. Include
// the union (missing fingers as well as extraneous triangles), not just
// those pixels that happen to be visible in both images.
export function outlineMatch(
  depth: Float32Array,
  c: Pick<Camera, 'width' | 'height' | 'cx' | 'cy' | 'scale' | 'mask'>,
  size = 512
) {
  let intersection = 0,
    union = 0
  for (let y = 0; y < size; y++) {
    const v = Math.floor(c.cy + ((y - size / 2) * c.scale) / 222)
    for (let x = 0; x < size; x++) {
      const u = Math.floor(c.cx + ((x - size / 2) * c.scale) / 222)
      const observed = v >= 0 && v < c.height && u >= 0 && u < c.width && c.mask[v * c.width + u] > 0
      const projected = depth[y * size + x] > -1
      if (observed || projected) union++
      if (observed && projected) intersection++
    }
  }
  return intersection / Math.max(1, union)
}

export function readChecks(value: unknown, count: number): ViewCheck[] | undefined {
  if (
    !Array.isArray(value) ||
    value.length !== count ||
    !value.every(
      (c) =>
        Number.isFinite(c?.angle) &&
        Math.abs(c.angle) <= 180 &&
        Number.isFinite(c.overlap) &&
        c.overlap >= 0 &&
        c.overlap <= 1
    )
  )
    return
  return value.map(({ angle, overlap }) => ({ angle, overlap }))
}
