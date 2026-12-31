import { describe, expect, it } from 'vitest'
import { measureBody } from './bodyFit'
import { captureFabric, decodeMap } from './fabricCapture'
import { fabricHeight, fabricWidth, type BodyView } from './design'

// Screen coordinates are encoded as color. Foreground includes black
// patches. Distinguish them from the background and occluded areas.
function photo(view: BodyView) {
  const width = 256,
    height = 500
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const mask = new Float32Array(width * height)
  const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.1, z: 0, visibility: 1 }))
  const profile = view === 'left' || view === 'right'
  for (const [i, row, dx] of [
    [11, 110, 55],
    [13, 175, 66],
    [15, 250, 56],
    [23, 250, 21],
    [25, 350, 21],
    [27, 450, 21],
    [29, 463, 21],
    [31, 470, 27]
  ]) {
    for (const j of [0, 1]) {
      const sign = j ? -1 : 1
      const offset = profile ? (i === 13 ? 12 : 0) : sign * (view === 'front' ? dx : -dx)
      p[i + j] = {
        x: (128 + offset) / width,
        y: row / height,
        z: profile ? sign * (view === 'left' ? -0.2 : 0.2) : 0,
        visibility: 1
      }
    }
  }
  for (let y = 100; y < 480; y++) {
    for (let x = 0; x < width; x++) {
      const offset = Math.abs(x - 128)
      const present = y < 252 ? offset < 39 || Math.abs(offset - 60) < 18 : Math.abs(offset - (profile ? 0 : 21)) < 17
      if (!present || (Math.abs(y - 180) < 5 && offset < 10)) continue
      const i = y * width + x
      mask[i] = 1
      data.set(y >= 450 ? [0, 0, 0, 255] : [x, Math.floor(y / 2), 105, 255], i * 4)
    }
  }
  // The near hand crosses the upper thigh in a side view.
  if (profile) {
    const i = view === 'left' ? 0 : 1
    p[19 + i] = { x: 128 / width, y: 281 / height, z: 0, visibility: 1 }
  }
  const image = { width, height, data } as ImageData
  const scan = measureBody(image, p, mask)!
  expect(scan.view).toBe(view)
  const packed = captureFabric(image, p, mask, scan)!
  expect(packed).toHaveLength(fabricWidth * fabricHeight * 4)
  mask.fill(0)
  expect(captureFabric(image, p, mask, scan)).toBeUndefined()
  const pixels = decodeMap(packed)
  expect(pixels).toHaveLength(fabricWidth * fabricHeight * 3)
  expect(pixels.includes(255)).toBe(false)
  const at = (x: number, y: number) => {
    const i = (x + y * fabricWidth) * 3
    return Array.from(pixels.subarray(i, i + 3))
  }
  return at
}

describe('Garment capture', () => {
  it('follows joint lines, preserves screen direction and keeps left and right panels anatomical on the rear view', () => {
    for (const side of ['front', 'back'] as const) {
      const at = photo(side)
      expect(at(96, 90)).toEqual([0, 0, 0])
      expect(at(96, 40)[2]).toBe(105)
      expect(at(55, 40)[0]).toBeLessThan(at(140, 40)[0])
      expect(at(12, 90)[0]).toBeCloseTo(side === 'front' ? 194 : 62, -1)
      expect(at(180, 90)[0]).toBeCloseTo(side === 'front' ? 62 : 194, -1)
      expect(at(48, 270)[0]).toBeCloseTo(side === 'front' ? 149 : 107, 0)
      expect(at(144, 270)[0]).toBeCloseTo(side === 'front' ? 107 : 149, 0)
      expect(at(10, 270)[0]).toBeLessThan(at(82, 270)[0])
      expect(at(48, 400)).toEqual([1, 1, 1])
    }
  })
  it('omits hidden limbs in profile and excludes the near sleeve from the torso', () => {
    for (const side of ['left', 'right'] as const) {
      const at = photo(side)
      const near = side === 'left' ? 0 : 1
      expect(at(12 + near * 168, 90)[2]).toBe(105)
      expect(at(12 + (1 - near) * 168, 90)).toEqual([0, 0, 0])
      expect(at(48 + near * 96, 206)).toEqual([0, 0, 0])
      expect(at(108, 40)).toEqual([0, 0, 0])
      expect(at(48 + near * 96, 302)[2]).toBe(105)
      for (const row of [240, 302, 405]) expect(at(48 + (1 - near) * 96, row)).toEqual([0, 0, 0])
    }
  })
})
