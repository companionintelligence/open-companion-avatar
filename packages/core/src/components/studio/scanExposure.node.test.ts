import { expect, it } from 'vitest'
import { correctExposure, exposureGains } from './scanExposure'
import type { Camera } from './scanSurface'

function observations(factor: number) {
  const samples = Float32Array.from({ length: 1500 }, (_, k) => (72 + (k % 80)) * factor)
  return { samples, score: new Float32Array(500).fill(0.7) }
}

it('balances the wraparound edge, preserves different front and back materials and rejects obstructions', () => {
  const frames = [0.8, 1, 1.25, 1].map(observations)
  for (const [i, frame] of frames.entries()) {
    for (let k = 0; k < 500; k++) {
      // Only adjacent pairs see a given section of the coat.
      const section = Math.floor(k / 125)
      if (section !== i && (section + 1) % 4 !== i) frame.score[k] = 0
      if (section === 2) frame.samples[3 * k] *= 0.55
      if (i === 1 && k % 5 === 0) frame.samples.fill(80, k * 3, k * 3 + 3)
    }
  }
  const gains = exposureGains(frames)
  for (const [i, expected] of [1.25, 1, 0.8, 1].entries()) {
    for (const g of gains[i]) expect(Math.abs(g - expected)).toBeLessThan(0.01)
  }
  expect(
    exposureGains([...frames].reverse())
      .reverse()
      .flat()
  ).toEqual(gains.flat().map((g) => expect.closeTo(g, 6)))
})

it('ignores low-support, clipped and already balanced input including sub-quantisation differences', () => {
  const absent = observations(1.4)
  absent.score.fill(0, 3)
  const clipped = observations(1)
  clipped.samples.fill(255)
  const gains = exposureGains([observations(1), observations(1.004), absent, clipped])
  for (const gain of gains) expect(gain).toEqual([1, 1, 1])
})

it('corrects each colour layer once without changing alpha or invalid samples', () => {
  const views = [0.8, 1.25].map((factor) => {
    const make = () => new Uint8ClampedArray([120 * factor, 100 * factor, 80 * factor, 45])
    const patch = { pixels: make(), size: 1, top: 0, left: 0, scale: 1, closeup: true }
    const frame = observations(factor)
    frame.samples.fill(-1, 0, 3)
    return { ...frame, view: { pixels: make(), portrait: patch, details: [patch] } as unknown as Camera }
  })
  correctExposure(views)
  for (const { samples, view } of views) {
    expect([...samples.slice(0, 3)]).toEqual([-1, -1, -1])
    for (const { pixels } of [view, view.portrait!]) {
      expect(pixels[3]).toBe(45)
      for (const [c, expected] of [120, 100, 80].entries()) expect(Math.abs(pixels[c] - expected)).toBeLessThan(2)
    }
  }
})

it('does not rebalance well aligned bright material to fit noise in deep shadow', () => {
  const a = observations(1)
  const b = observations(1)
  a.samples.fill(18)
  b.samples.fill(22)
  a.samples.fill(215, 1005)
  b.samples.fill(215, 1005)
  expect(exposureGains([a, b])).toEqual([
    [1, 1, 1],
    [1, 1, 1]
  ])
})
