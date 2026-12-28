import { MathUtils, type BufferGeometry, type MeshStandardMaterial } from 'three'
import { shirtWidth as width, shirtHeight as height } from './design'

// Project the observed fabric onto the front UV islands. Normalize around
// the captured dye so the user's color controls keep working after a reload.
export function paintShirt(g: BufferGeometry, material: MeshStandardMaterial, encoded: string, shoulder: number) {
  const canvas = material.map?.image as HTMLCanvasElement | undefined
  if (!canvas?.getContext || !g.index) return
  const ctx = canvas.getContext('2d')!
  const w = canvas.width,
    h = canvas.height
  const target = ctx.getImageData(0, 0, w, h)
  const data = Uint8Array.from(atob(encoded), (s) => s.charCodeAt(0))
  const means = [0, 0, 0]
  for (let i = 0; i < data.length; i++) means[i % 3] += data[i] / (width * height)
  const { position, uv } = g.attributes
  const points = Array.from({ length: position.count }, (_, i) => ({
    u: uv.getX(i) * w - 0.5,
    v: uv.getY(i) * h - 0.5,
    x: 0.5 + position.getX(i) / 0.292,
    y: (shoulder - position.getY(i) - 0.026) / 0.387,
    z: position.getZ(i)
  }))
  const ids = g.index.array
  for (let i = 0; i < ids.length; i += 3) {
    const a = points[ids[i]],
      b = points[ids[i + 1]],
      c = points[ids[i + 2]]
    if (Math.max(a.z, b.z, c.z) < 0.028 || Math.max(a.y, b.y, c.y) < 0 || Math.min(a.y, b.y, c.y) > 1) continue
    const det = (b.v - c.v) * (a.u - c.u) + (c.u - b.u) * (a.v - c.v)
    if (Math.abs(det) < 1e-7) continue
    const right = Math.min(w - 1, Math.max(a.u, b.u, c.u)),
      bottom = Math.min(h - 1, Math.max(a.v, b.v, c.v))
    for (let y = Math.max(0, Math.ceil(Math.min(a.v, b.v, c.v))); y <= bottom; y++)
      for (let x = Math.max(0, Math.ceil(Math.min(a.u, b.u, c.u))); x <= right; x++) {
        const l = ((b.v - c.v) * (x - c.u) + (c.u - b.u) * (y - c.v)) / det
        const m = ((c.v - a.v) * (x - c.u) + (a.u - c.u) * (y - c.v)) / det
        const n = 1 - l - m
        if (l < 0 || m < 0 || n < 0) continue
        const u = a.x * l + b.x * m + c.x * n,
          v = a.y * l + b.y * m + c.y * n
        const fade =
          MathUtils.smoothstep(Math.min(u, 1 - u, v, 1 - v), 0, 0.12) *
          MathUtils.smoothstep(a.z * l + b.z * m + c.z * n, 0.028, 0.07)
        if (fade === 0) continue
        const src = (Math.floor(v * height) * width + Math.floor(u * width)) * 3
        const dest = (y * w + x) * 4
        if (data[src] + data[src + 1] + data[src + 2] === 0) continue
        for (let k = 0; k < 3; k++) {
          const ratio = (data[src + k] + 6) / (means[k] + 6)
          target.data[dest + k] *= MathUtils.lerp(1, ratio, fade * 0.9)
        }
      }
  }
  ctx.putImageData(target, 0, 0)
  material.map!.needsUpdate = true
}
