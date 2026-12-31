import { expect, it } from 'vitest'
import { clothTrack } from './clothTrack'

it('keeps a one-tick fold entirely missed by equally spaced garment samples', () => {
  const frames = Array.from({ length: 61 }, (_, i) => Float32Array.of(i === 2 ? 0.04 : 0, 0, i / 60))
  const { keys, values } = clothTrack(frames, 5)
  expect(keys).toHaveLength(5)
  expect(keys).toContain(2)
  expect(keys[0]).toBe(0)
  expect(keys.at(-1)).toBe(60)
  for (const [i, frame] of frames.entries()) {
    const weights = values.slice(i * keys.length, (i + 1) * keys.length)
    expect(weights.every((w) => w >= 0)).toBe(true)
    expect(weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6)
    frame.forEach((v, d) => expect(weights.reduce((sum, w, j) => sum + w * frames[keys[j]][d], 0)).toBeCloseTo(v, 6))
  }
})
it('can reuse the same fold at a different time, including between two rest shapes', () => {
  const frames = [0, 1, 0, 0, 0, 0.6, 0].map((v) => Float32Array.of(v, 0, 0))
  const { keys, values } = clothTrack(frames, 3)
  expect(keys).toEqual([0, 1, 6])
  expect(values[5 * 3 + 1]).toBeCloseTo(0.6)
  expect(values[2 * 3 + 1]).toBe(0)
})
it('has finite weights and unique keys for a stationary panel', () => {
  const { keys, values } = clothTrack(
    Array.from({ length: 20 }, () => new Float32Array(9)),
    8
  )
  expect(new Set(keys).size).toBe(8)
  expect(values.every(Number.isFinite)).toBe(true)
})
