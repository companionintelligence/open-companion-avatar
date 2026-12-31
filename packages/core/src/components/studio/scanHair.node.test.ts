import { describe, it, expect } from 'vitest'
import { groom, restoreHair, fiberDirection } from './scanHair'
import type { Camera } from './scanSurface'

function camera(hair = true): Camera {
  const mask = new Uint8Array(120 * 240)
  mask.fill(1, 26 * 120, 200 * 120)
  return {
    width: 120,
    height: 240,
    mask,
    pose: [],
    pixels: new Uint8ClampedArray(120 * 240 * 4),
    cx: 60,
    cy: 120,
    cos: 1,
    sin: 0,
    scale: 120,
    distance: 4,
    hair: { x: 40, y: 0, width: 40, confidence: new Uint8Array(1600).fill(hair ? 250 : 0) }
  }
}
function patch() {
  return {
    fingerTags: new Float32Array(3),
    splat: new Float32Array(12),
    viewChecks: [],
    positions: new Float32Array([0, 1.68, 0.01, 0.008, 1.69, 0.01, 0.016, 1.68, 0.01]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 2, 1]),
    uv: new Float32Array([0.2, 0.3, 0.22, 0.3, 0.25, 0.31]),
    pixels: new Uint8ClampedArray(4),
    size: 1
  }
}
describe('multi-view hair', () => {
  it('recovers broad low-contrast waves when adjacent pixel differences vanish', () => {
    const c = camera()
    for (let y = 0; y < c.height; y++)
      for (let x = 0; x < c.width; x++) {
        const v = 25 + Math.round(3 * Math.cos(((x + y - 100) * Math.PI) / 18))
        c.pixels.set([v, v, v, 255], 4 * (y * c.width + x))
      }
    const flow = fiberDirection(c, 60, 40)
    expect(flow).toBeDefined()
    expect(Math.abs(flow!.x + flow!.y)).toBeLessThan(0.1)
  })
  it('uses the orientation of visible strands and falls back on flat areas', () => {
    const c = camera()
    expect(fiberDirection(c, 60, 40)).toBeUndefined()
    for (let i = 0; i < c.mask.length; i++) c.pixels[4 * i + 1] = i % 4 < 2 ? 110 : 40
    const a = fiberDirection(c, 60, 40)!
    expect(Math.abs(a.y)).toBeCloseTo(1)
    expect(a.anisotropy).toBeGreaterThan(0.9)
  })
  it('restores a clipped hair boundary without admitting disconnected background', () => {
    const c = camera()
    restoreHair(c)
    expect(c.mask[25 * 120 + 60]).toBe(1)
    expect(c.mask[5 * 120 + 60]).toBe(0)
  })
  it('requires multiple visible directions and keeps the atlas and unit normals intact', () => {
    const a = camera(),
      b = { ...camera(), sin: 0.6, cos: 0.8 }
    const mesh = patch()
    expect(groom(mesh, [a, a])).toBe(0)
    expect(groom(mesh, [a, { ...b, hair: camera(false).hair }])).toBe(0)
    a.mask.fill(1)
    b.mask.fill(1)
    expect(groom(mesh, [a, b])).toBeGreaterThan(0)
    expect(mesh.positions.length).toBeGreaterThan(9)
    expect(mesh.indices.every((i) => i < mesh.positions.length / 3)).toBe(true)
    expect(mesh.uv.length).toBe((2 * mesh.positions.length) / 3)
    for (let i = 0; i < mesh.positions.length; i += 3)
      expect(Math.hypot(...mesh.normals.subarray(i, i + 3))).toBeCloseTo(1, 4)
  })
})
