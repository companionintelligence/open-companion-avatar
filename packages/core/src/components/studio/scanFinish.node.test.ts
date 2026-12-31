import { expect, it } from 'vitest'
import { finishMaps } from './scanFinish'
import { surfaceGloss } from './scanFeatures'

it('uses detected eyelid and lip perimeters to localize shine, including on a rolled head', () => {
  const points = Array.from({ length: 478 }, () => ({ x: 0, y: 0, z: 0 }))
  for (const [ids, x, y, w, h] of [
    [[33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], -30, 0, 15, 5],
    [[61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146], 0, 57, 23, 7]
  ] as [number[], number, number, number, number][]) {
    ids.forEach((id, j) => {
      const a = (j * 2 * Math.PI) / ids.length
      points[id] = { x: x + w * Math.cos(a), y: y + h * Math.sin(a) + 0.4 * w * Math.cos(a), z: 0 }
    })
  }
  const gloss = surfaceGloss(points, 0.001)
  expect(gloss(-30, 0)).toBeGreaterThan(gloss(0, 57))
  expect(gloss(0, 57)).toBeGreaterThan(0)
  expect(gloss(-22, -5)).toBe(0)
  expect(gloss(25, 24)).toBe(0)
})

it('keeps blank and untextured regions flat and encodes localized nonmetal detail', () => {
  const size = 128
  const px = new Uint8ClampedArray(4 * size * size).fill(255)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      px.fill(100 + (x >= 62 && x < 66 ? 16 : 0), i, i + 3)
    }
  const sample = {
    size,
    pixels: px,
    uv: new Float32Array([0.1, 0.1, 0.9, 0.1, 0.1, 0.9, 0.9, 0.9]),
    indices: new Uint32Array([0, 1, 2, 1, 3, 2]),
    positions: new Float32Array([-0.1, 1.7, 0.1, 0.1, 1.7, 0.1, -0.1, 1.5, 0.1, 0.1, 1.5, 0.1]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1])
  }
  const { normal, roughness, side } = finishMaps(sample)
  expect(side).toBe(size / 2)
  const sideView = {
    cos: 1,
    sin: 0,
    cx: 64,
    cy: 64,
    scale: 24,
    distance: 2,
    hair: { x: 0, y: 0, width: 128, confidence: new Uint8Array(128 * 128).fill(255) }
  } as import('./scanSurface').Camera
  const scalp = finishMaps(sample, [sideView, sideView]).roughness
  const centre = 4 * (32 * side + 32) + 1
  expect(scalp[centre]).toBeGreaterThan(roughness[centre] + 25)
  const idx = 4 * (Math.floor(side / 2) * side + 14)
  expect([...normal.slice(idx, idx + 4)]).toEqual([128, 128, 255, 255])
  expect(roughness[idx + 2]).toBe(0)
  expect(roughness[idx + 1]).toBeLessThan(210)
  expect(normal.some((v, i) => i % 4 === 0 && v < 127)).toBe(true)
  expect(normal.some((v, i) => i % 4 === 0 && v > 128)).toBe(true)
  expect(normal.filter((_, i) => i % 4 === 2).every((v) => v >= 250)).toBe(true)
})
