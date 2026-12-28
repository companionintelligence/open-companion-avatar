import { expect, it } from 'vitest'
import { balanceLighting } from './lighting'

it('softens directional shadows without losing small features or painting through a mask', () => {
  const size = 320
  const data = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const a = x < 160 ? 0.55 : 1.07
      if ((x - 110) ** 2 + (y - 120) ** 2 < 135) continue
      data.set([178 * a, 128 * a, 106 * a, 255], (y * size + x) * 4)
    }
  const p = (x: number, y: number) => (y * size + x) * 4
  data[p(118, 100)] = 52
  balanceLighting(data, size, size)
  expect(data[p(110, 120) + 3]).toBe(0)
  expect(data[p(110, 120)]).toBe(0)
  expect(data[p(118, 100)] / data[p(119, 100)]).toBeCloseTo(52 / 98, 1)
  expect(data[p(240, 160)] - data[p(80, 160)]).toBeLessThan(70)
  expect(data[p(80, 160) + 3]).toBe(255)
})
