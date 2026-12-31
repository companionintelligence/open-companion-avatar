import { expect, it } from 'vitest'
import { portraitSurface, refineSkin, skinField } from './realSkin'

const width = 524,
  height = 436,
  middle = 145 * width + 286
const pixels = () => {
  const data = new Uint8ClampedArray(width * height * 4).fill(132)
  for (let i = 3; i < data.length; i += 4) data[i] = 255
  return data
}

it('varies photo roughness only for trusted local detail without reusing personal data', () => {
  const p = pixels()
  const base = skinField().roughness
  const at = middle * 4
  const initial = base[middle]
  expect(portraitSurface(p).roughness[middle]).toBe(initial)
  p.set([117, 117, 117, 255], at)
  const cavity = portraitSurface(p)
  expect(cavity.roughness[middle]).toBeGreaterThan(initial + 4)
  expect(cavity.roughness[middle]).toBeLessThanOrEqual(initial + 13)
  expect(base[middle]).toBe(initial)
  p.set([132, 92, 132, 255], at)
  expect(portraitSurface(p).roughness[middle]).toBe(initial)
  p.set([117, 117, 117, 255], at)
  for (const value of [6, 252]) {
    const clipped = pixels()
    clipped.fill(value - 4)
    clipped.set([value, value, value, 255], at)
    for (let i = 3; i < clipped.length; i += 4) clipped[i] = 255
    expect(portraitSurface(clipped).roughness[middle]).toBe(initial)
  }
  p[at + 3 + 12] = 0
  expect(portraitSurface(p).roughness[middle]).toBe(initial)
  expect(cavity.roughness[middle]).toBeGreaterThan(initial + 4)
})

it('damps template bumps only on observed skin while preserving unit normals', () => {
  const p = pixels()
  const normals = (x: number, confidence: number) => {
    const data = pixels()
    for (let i = 0; i < data.length; i += 4) data.set([x, 128, 230, 255], i)
    const canvas = {
      getImageData: () => ({ data }),
      putImageData: () => {},
    } as unknown as CanvasRenderingContext2D
    for (let i = 3; i < p.length; i += 4) p[i] = confidence
    refineSkin(canvas, true, portraitSurface(p))
    const v = Array.from(data.slice(4 * middle, 4 * middle + 3), (n) => (n - 128) / 127)
    expect(Math.hypot(...v)).toBeCloseTo(1, 2)
    return v[0]
  }
  const base = normals(179, 0) - normals(77, 0)
  const seen = normals(179, 255) - normals(77, 255)
  expect(seen).toBeLessThan(base * 0.5)
})
