import type { Camera } from './scanSurface'

// A turning person moves their wrists, feet and shoulders relative to the
// torso. Align observed landmarks with their robust multi-view estimates
// before intersecting masks. Preserve the reference view and the head.
export function stabilize(cameras: Camera[], joints: number[][]) {
  const first = cameras[0]
  for (const j of [13, 14, 15, 16, 25, 26, 27, 28, 29, 30, 31, 32]) {
    const p = first.pose[j]
    if (p.visibility < 0.65) continue
    const k = (1 - joints[j][2] / first.distance) / first.scale
    const anchor = j >= 25 ? 0.75 : 0.6
    joints[j][0] += anchor * ((p.x - first.cx) * k - joints[j][0])
    joints[j][1] += anchor * (0.89 + (first.cy - p.y) * k - joints[j][1])
  }
  for (const c of cameras.slice(1)) {
    const { scale, cx, cy, distance, cos, sin, pose, width, height } = c
    const controls: { u: number; v: number; dx: number; dy: number; weight: number }[] = []
    for (const j of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 31, 32]) {
      const p = pose[j]
      if (p.visibility < 0.42) continue
      const [x, y, z] = joints[j]
      const f = scale / (1 - (x * sin + z * cos) / distance)
      const u = cx + f * (x * cos - z * sin),
        v = cy + f * (0.89 - y)
      const dx = p.x - u,
        dy = p.y - v
      if (Math.hypot(dx, dy) > scale * 0.205) continue
      controls.push({ u, v, dx, dy, weight: p.visibility ** 2 })
    }
    if (controls.length < 4) continue
    const offset = (x: number, y: number) => {
      let sum = 2,
        dx = 0,
        dy = 0
      for (const p of controls) {
        const w = p.weight / (0.35 + ((p.u - x) ** 2 + (p.v - y) ** 2) / (0.15 * scale) ** 2) ** 2
        sum += w
        dx += p.dx * w
        dy += p.dy * w
      }
      const gain = Math.min(1, Math.max(0, (y - cy + scale * 0.63) / (scale * 0.12)))
      return [(gain * dx) / sum, (gain * dy) / sum]
    }
    const step = 10
    const stride = Math.ceil(width / step) + 1
    const grid = Array.from({ length: stride * (Math.ceil(height / step) + 1) }, (_, i) =>
      offset((i % stride) * step, Math.floor(i / stride) * step)
    )
    // Resample once on a smooth displacement grid. The colour and binary
    // matte always address the same source texel.
    const rgba = new Uint32Array(c.pixels.buffer, c.pixels.byteOffset, width * height)
    const corrected = new Uint32Array(width * height)
    const mask = new Uint8Array(c.mask.length)
    for (let y = 0; y < height; y++) {
      const v = (y % step) / step,
        base = Math.floor(y / step) * stride
      for (let x = 0; x < width; x++) {
        const u = (x % step) / step,
          k = base + Math.floor(x / step)
        const a = grid[k],
          b = grid[k + 1],
          d = grid[k + stride],
          e = grid[k + stride + 1]
        const sx = x + Math.round((1 - v) * ((1 - u) * a[0] + u * b[0]) + v * ((1 - u) * d[0] + u * e[0]))
        const sy = y + Math.round((1 - v) * ((1 - u) * a[1] + u * b[1]) + v * ((1 - u) * d[1] + u * e[1]))
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue
        const src = sx + sy * width,
          dst = x + y * width
        corrected[dst] = rgba[src]
        mask[dst] = c.mask[src]
      }
    }
    c.mask = mask
    c.pixels = new Uint8ClampedArray(corrected.buffer)
    if (c.details)
      c.details = c.details.map((crop, i) => {
        if (i === 0) return crop
        const wrist = pose[14 + i]
        const [dx, dy] = offset(wrist.x, wrist.y)
        return { ...crop, left: crop.left - dx, top: crop.top - dy }
      })
    c.pose = pose.map((p) => {
      const [dx, dy] = offset(p.x, p.y)
      return { ...p, x: p.x - dx, y: p.y - dy }
    })
  }
}
