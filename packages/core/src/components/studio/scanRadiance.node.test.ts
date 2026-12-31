import { expect, it } from 'vitest'
import { fitRadiance } from './scanRadiance'
import type { Camera } from './scanSurface'

const size = 64
function camera(intensity: number) {
  const pixels = Uint8ClampedArray.from({ length: size * size * 4 }, (_, i) => (i % 4 === 3 ? 255 : intensity))
  return {
    width: size,
    height: size,
    mask: new Uint8Array(size * size).fill(1),
    pixels,
    cx: 32,
    cy: 32,
    sin: 0,
    cos: 1,
    scale: 100,
    distance: 3.5
  } as Camera
}
function texture() {
  return Uint8ClampedArray.from({ length: size * size * 4 }, (_, i) => (i % 4 === 3 ? 255 : 88 + ((i >> 2) % 2) * 8))
}
const surface = {
  positions: new Float32Array([-0.24, 1.13, 0, 0.24, 1.13, 0, 0.24, 0.65, 0, -0.24, 0.65, 0]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3])
}
const uv = [0.125, 0.125, 0.875, 0.125, 0.875, 0.875, 0.125, 0.875]
const center = 4 * (32 * size + 32)

it('keeps a pixel-centred ramp aligned to its source views', () => {
  const ramp = camera(0)
  // Symmetric image about the sensor midpoint, in pixel-index units.
  ramp.cx = ramp.cy = (size - 1) / 2
  for (let i = 0; i < size * size; i++) {
    const tone = (i % size) * 3
    ramp.pixels.fill(tone, 4 * i, 4 * i + 3)
  }
  const px = ramp.pixels.slice()
  fitRadiance(px, size, surface, surface.indices, uv, [ramp, ramp])
  expect(px[center]).toEqual(ramp.pixels[center])
})
it('reduces a shared colour error without copying an outlier or smearing fine detail', () => {
  const px = texture()
  fitRadiance(px, size, surface, surface.indices, uv, [camera(113), camera(114), camera(110), camera(255)])
  expect(px[center]).toBeGreaterThan(97)
  expect(px[center]).toBeLessThan(116)
  expect(px[center + 4] - px[center]).toBeGreaterThanOrEqual(7)
  expect(px[0]).toEqual(88)
  expect(px[center + 3]).toEqual(255)
})
it('requires observations from distinct cameras and honours the foreground mask', () => {
  const px = texture()
  const hidden = camera(210)
  hidden.mask.fill(0)
  fitRadiance(px, size, surface, surface.indices, uv, [camera(180), hidden])
  expect(px).toEqual(texture())
})
it('keeps the hidden layer behind the front surface out of the correction', () => {
  const px = texture()
  const mesh = {
    indices: new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]),
    positions: new Float32Array([...surface.positions, ...surface.positions.map((p, i) => (i % 3 === 2 ? p + 0.1 : p))])
  }
  const coords = uv.map((x) => x * 0.42)
  fitRadiance(px, size, mesh, mesh.indices, [...coords, ...coords.map((x) => x + 0.55)], [camera(130), camera(125)])
  expect(px[(12 * size + 12) * 4]).toEqual(88)
  expect(px[(48 * size + 48) * 4]).toBeGreaterThan(100)
})
