import { describe, it, expect } from 'vitest'
import { stereo, matte } from './scanStereo'
import type { Camera } from './scanSurface'

function plane(sin: number, pattern = true): Camera {
  const width = 192,
    height = 200,
    scale = 500,
    distance = 4,
    cos = Math.sqrt(1 - sin * sin)
  const pixels = new Uint8ClampedArray(width * height * 4)
  // Analytic camera ray intersections with z = -8 mm. The input
  // vertices are initially on z = 0, in front of the true surface.
  for (let i = 0; i < width * height; i++) {
    const u = ((i % width) + 0.5 - 96) / scale
    const x = (u - 0.008 * (sin - (u * cos) / distance)) / (cos + (u * sin) / distance)
    pixels.fill(pattern ? 120 + 75 * Math.sin(300 * x) + 20 * Math.cos(141 * x) : 128, i * 4, i * 4 + 3)
  }
  return {
    width,
    height,
    scale,
    distance,
    cos,
    sin,
    pixels,
    cx: 96,
    cy: 100,
    mask: new Uint8Array(width * height).fill(1),
    pose: []
  }
}
describe('local stereo refinement', () => {
  it('recovers recessed texture while leaving uniform patches unchanged', () => {
    for (const pattern of [true, false]) {
      const views = [-0.6, 0, 0.6].map((s) => plane(s, pattern))
      const positions = new Float32Array([-0.006, 0.884, 0, 0.006, 0.884, 0, 0, 0.896, 0])
      const matches = stereo({ positions, indices: new Uint32Array([0, 1, 2]) }, views)
      expect(matches).toBe(pattern ? 3 : 0)
      for (const i of [2, 5, 8]) expect(Math.abs(positions[i] - (pattern ? -0.008 : 0))).toBeLessThan(0.002)
    }
  })
  it('snaps a soft segmentation fringe to its observed color edge', () => {
    const view = plane(0, false)
    for (let i = 0; i < view.mask.length; i++) {
      if (i % view.width >= 98) view.mask[i] = 0
      if (i % view.width >= 96) view.pixels.fill(250, i * 4, i * 4 + 3)
    }
    matte(view)
    expect(view.mask.slice(96 * 192 + 94, 96 * 192 + 99)).toEqual(new Uint8Array([1, 1, 0, 0, 0]))
  })
})
