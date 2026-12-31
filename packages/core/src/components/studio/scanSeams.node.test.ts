import { expect, it } from 'vitest'
import { levelSeams } from './scanSeams'

it('matches shared edges across two exposures and leaves remote texels and alpha unchanged', () => {
  const size = 64
  const px = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const base = (x < 32 ? 70 : 122) + (y % 2) * 30
      px.set([base, 145, 100, 255], 4 * (y * size + x))
    }
  const original = px.slice()
  const ids = new Uint32Array([0, 1, 2, 1, 0, 3])
  const split = new Uint32Array([0, 1, 2, 3, 4, 5])
  const uv = [16, 8, 16, 55, 4, 24, 48, 55, 48, 8, 54, 24].map((t) => (t + 0.5) / size)
  levelSeams(px, size, ids, split, uv)
  for (let y = 12; y < 49; y++) {
    const a = (y * size + 16) * 4,
      b = (y * size + 48) * 4
    expect(Math.abs(px[b] - px[a])).toBeLessThan(12)
    expect(Math.abs(px[a + size * 4] - px[a])).toBeGreaterThan(25)
    expect(px.slice(a + 1, a + 4)).toEqual(original.slice(a + 1, a + 4))
    expect(px[a + 60]).toBe(original[a + 60])
  }
})
it('matches what the GPU samples even when a cut lands between two texel centres', () => {
  const size = 64,
    px = new Uint8ClampedArray(size * size * 4)
  for (let i = 0; i < size * size; i++) px.set([i % size === 15 ? 158 : 84, 100, 100, 255], i * 4)
  const uv = [16, 8, 16, 55, 4, 23, 48, 55, 48, 8, 54, 23].map((v) => v / size)
  levelSeams(px, size, new Uint32Array([0, 1, 2, 1, 0, 3]), new Uint32Array([0, 1, 2, 3, 4, 5]), uv)
  const sample = (x: number) => (px[(24 * size + x - 1) * 4] + px[(24 * size + x) * 4]) / 2
  expect(Math.abs(sample(16) - sample(48))).toBeLessThan(3)
  expect(px[(24 * size + 15) * 4] - px[(24 * size + 16) * 4]).toBeGreaterThan(60)
})
it('corrects a join visible only when a viewer halves the texture resolution', () => {
  const size = 64,
    px = new Uint8ClampedArray(size * size * 4)
  for (let i = 0; i < size * size; i++) px.set([i % size === 17 ? 158 : 84, 100, 100, 255], i * 4)
  const uv = [16, 8, 16, 55, 4, 23, 48, 55, 48, 8, 54, 23].map((v) => (v + 0.5) / size)
  levelSeams(px, size, new Uint32Array([0, 1, 2, 1, 0, 3]), new Uint32Array([0, 1, 2, 3, 4, 5]), uv)
  const at = (x: number) => px[(24 * size + x) * 4]
  const half = (x: number) => (at(x - 2) + at(x - 1) + 3 * at(x) + 3 * at(x + 1)) / 8
  expect(Math.abs(at(16) - at(48))).toBeLessThan(2)
  expect(Math.abs(half(16) - half(48))).toBeLessThan(12)
})
it('does not join nearby triangles that share only one vertex', () => {
  const px = Uint8ClampedArray.from({ length: 16 * 16 * 4 }, (_, i) => i % 255)
  const original = px.slice()
  levelSeams(
    px,
    16,
    new Uint32Array([0, 1, 2, 0, 4, 3]),
    new Uint32Array([0, 1, 2, 3, 4, 5]),
    [0, 0, 0.1, 0.2, 0.2, 0.4, 0.4, 0.5, 0.6, 0.9, 0.9, 0.7]
  )
  expect(px).toEqual(original)
})

it('matches oblique joins at both display scales while keeping the correction bounded', () => {
  const size = 96
  const px = new Uint8ClampedArray(size * size * 4)
  for (let k = 0; k < px.length; k += 4) px.set([(k / 4) % size < 48 ? 70 : 138, 90, 90, 255], k)
  const uv = [14, 13, 28, 65, 8, 26, 81, 64, 61, 23, 85, 19].map((v) => v / size)
  levelSeams(px, size, new Uint32Array([0, 1, 2, 1, 0, 3]), new Uint32Array([0, 1, 2, 3, 4, 5]), uv)
  for (let k = 0; k < px.length; k += 4)
    expect(Math.abs(px[k] - ((k / 4) % size < 48 ? 70 : 138))).toBeLessThanOrEqual(44)
  function sample(x: number, y: number, scale: number) {
    const u = x / scale - 0.5
    const v = y / scale - 0.5
    let total = 0
    for (let row = Math.floor(v); row < Math.floor(v) + 2; row++) {
      for (let col = Math.floor(u); col < Math.floor(u) + 2; col++) {
        const w = (1 - Math.abs(col - u)) * (1 - Math.abs(row - v))
        for (let j = 0; j < scale; j++)
          for (let i = 0; i < scale; i++)
            total += (w * px[4 * ((row * scale + j) * size + col * scale + i)]) / (scale * scale)
      }
    }
    return total
  }
  for (const scale of [1, 2]) {
    let gap = 0
    for (let i = 0; i < 100; i++) {
      const t = (i + 0.5) / 100
      gap += Math.abs(sample(14 + 14 * t, 13 + 52 * t, scale) - sample(61 + 20 * t, 23 + 41 * t, scale))
    }
    expect(gap / 100).toBeLessThan(1)
  }
})
