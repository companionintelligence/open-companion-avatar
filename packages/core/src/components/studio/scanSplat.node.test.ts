import { expect, it } from 'vitest'
import { fitSplats, decodeSplat } from './scanSplat'
const samples = (angle: number, r: number, quality = 1) => ({
  view: { sin: Math.sin(angle), cos: Math.cos(angle) },
  score: Float32Array.of(quality),
  samples: Float32Array.of(r, 90, 20)
})
it('fits a bounded directional colour field without baking the frontal view onto the back', () => {
  const data = fitSplats(
    [-1, -0.5, 0, 0.5, 1].map((t) => samples(t, 115 + 35 * Math.sin(t))).concat(samples(0.1, 250, 0.00001)),
    Float32Array.of(0, 0, 1)
  )
  const [base, gain] = decodeSplat(data[0])
  expect(base).toBeCloseTo(115, 0)
  expect(gain).toBeGreaterThan(28)
  expect(gain).toBeLessThan(36)
  expect(decodeSplat(data[1])).toEqual([90, 0])
  expect(data[3]).toBeGreaterThan(0.5)
})
it('distinguishes a single observation without angular support from a hole', () => {
  const one = fitSplats([samples(0, 110), samples(1, -1)], Float32Array.of(0, 0, 1))
  expect(one[2] >>> 16).toBe(1)
  expect(one[3]).toBe(0)
  expect(fitSplats([samples(0, -1)], Float32Array.of(0, 0, 1))[2] >>> 16).toBe(0)
  const three = fitSplats([samples(-0.5, 100), samples(0, 110), samples(0.5, 120)], Float32Array.of(0, 0, 1))
  expect(three[2] >>> 16).toBe(3)
  expect(decodeSplat(three[2])).toEqual([20, 0])
})
it('leaves unsupported or occluded regions to their mesh', () => {
  expect(fitSplats([samples(0, 155), samples(1, -1)], Float32Array.of(0, 0, 1))[3]).toBe(0)
  expect(fitSplats([samples(0, 20), samples(0, 240), samples(0, 20)], Float32Array.of(0, 0, -1))[3]).toBe(0)
})
