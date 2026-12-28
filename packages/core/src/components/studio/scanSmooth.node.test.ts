import { it, expect } from 'vitest'
import { smoothProfile } from './scanSmooth'

it('rounds a terraced jaw without shrinking a flat patch or moving the outline by more than 2 mm', () => {
  const vertices: number[] = [],
    indices: number[] = []
  for (let i = 0; i < 13; i++)
    for (let j = 0; j < 13; j++) {
      vertices.push((j - 6) * 0.006, 1.55 + i * 0.006, 0.1 + (i % 2) * 0.003)
      const k = 13 * i + j
      if (i && j) indices.push(k - 14, k - 13, k, k - 14, k, k - 1)
    }
  const positions = new Float32Array(vertices),
    before = positions.slice()
  const mesh = { positions, indices: new Uint32Array(indices) }
  const mid = 3 * (6 * 13 + 6)
  smoothProfile(mesh)
  expect(Math.abs(positions[mid + 2] - positions[mid + 2 + 39])).toBeLessThan(0.0009)
  expect(positions[mid]).toBeCloseTo(before[mid], 5)
  for (let k = 0; k < before.length; k += 3)
    expect(Math.hypot(...positions.slice(k, k + 3).map((x, i) => x - before[k + i]))).toBeLessThan(0.00201)
  for (let i = 1; i < before.length; i += 3) positions[i] -= 0.7
  const body = positions.slice()
  smoothProfile(mesh)
  expect(positions).toEqual(body)
})
it('leaves a high-density eye or lip patch alone', () => {
  const positions = new Float32Array([0, 1.62, 0.13, 0.0009, 1.62, 0.13, 0, 1.621, 0.1302])
  const before = positions.slice()
  smoothProfile({ positions, indices: new Uint32Array([0, 1, 2]) })
  expect(positions).toEqual(before)
})
