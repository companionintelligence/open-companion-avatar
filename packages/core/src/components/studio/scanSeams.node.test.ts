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
