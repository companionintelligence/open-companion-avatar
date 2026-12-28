import { MathUtils } from 'three'
import type { Splats } from './gaussian'

/** Fade the capture's own shoulders and collar out over the rig's neck. Preserve the shared
 * cloud and expression order, including when a visitor changes back to an imported portrait. */
export function trimShoulders(data: Splats): Splats {
  const colors = data.colors.slice()
  for (let i = 0; i < data.count; i++) {
    const y = data.centers[i * 3 + 1]
    const z = data.centers[i * 3 + 2]
    const fade = MathUtils.smoothstep(y, 1.535, 1.57) * MathUtils.smoothstep(z, -0.034, -0.008)
    colors[i * 4 + 3] = Math.round(colors[i * 4 + 3] * fade)
  }
  return { ...data, colors }
}

/** Single-view capture leaves a hole behind the teeth once the jaw opens. Fit a
 * dark inner surface behind the lips, anchored to the press (or legacy smile) field.
 * Its depth hides the back of the neck while leaving nearer teeth and lips visible. */
export function preparePortrait(data: Splats, deltas?: Float32Array, compact = false) {
  const { count, centers } = data
  if (!deltas) return null
  const span = 3 * count
  const field = deltas.length === 12 * span ? 3 : 2
  let x = 0,
    y = 0,
    z = 0,
    total = 0
  for (let k = 0; k < span; k += 3) {
    const i = field * span + k
    const weight = deltas[i] ** 2 + deltas[i + 1] ** 2 + deltas[i + 2] ** 2
    x += weight * centers[k]
    y += weight * centers[k + 1]
    z += weight * centers[k + 2]
    total += weight
  }
  if (!total) return null
  const added = 25
  // Fit the mouth before dropping fully masked shoulders, so the lip surface stays
  // identical across quality tiers. Keep even a single unit of alpha at the collar.
  let visible = count
  if (compact) {
    for (let i = 0; i < count; i++) if (data.colors[i * 4 + 3] === 0) visible--
    if (!visible) return null
  }
  const size = visible + added
  const positions = new Float32Array(size * 3)
  const scales = new Float32Array(size * 3)
  const rotations = new Float32Array(size * 4)
  const colors = new Uint8Array(size * 4)
  const channels = deltas.length / span
  const motion = new Float32Array(size * 3 * channels)
  // Each movement channel has its own contiguous xyz block. Use the same point
  // order for every block as for the CPU depth sorter and GPU colour texture.
  function copy(from: Float32Array | Uint8Array, to: Float32Array | Uint8Array, stride: number, fields = 1) {
    for (let f = 0; f < fields; f++) {
      let dest = f * size * stride
      const start = f * count * stride
      if (visible === count) {
        to.set(from.subarray(start, start + count * stride), dest)
        continue
      }
      for (let i = 0; i < count; i++) {
        if (data.colors[i * 4 + 3] === 0) continue
        for (let axis = 0; axis < stride; axis++) to[dest++] = from[start + i * stride + axis]
      }
    }
  }
  copy(centers, positions, 3)
  copy(data.scales, scales, 3)
  copy(data.rotations, rotations, 4)
  copy(data.colors, colors, 4)
  copy(deltas, motion, 3, channels)
  for (let i = 0; i < added; i++) {
    const k = visible + i
    const row = Math.floor(i / 5)
    positions.set([x / total + ((i % 5) - 2) * 0.006, y / total + (row - 2) * 0.004, z / total - 0.023], k * 3)
    colors.set(row <= 1 ? [99, 39, 53, 255] : [47, 14, 20, 255], k * 4)
    rotations[k * 4 + 3] = 1
    scales.set([0.005, 0.0045, 0.002], k * 3)
    motion[k * 3 + 1] = -0.019
  }
  return { data: { count: size, centers: positions, scales, rotations, colors }, motion, mouthStart: visible }
}
