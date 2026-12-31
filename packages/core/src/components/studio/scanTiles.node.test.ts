import { describe, it, expect } from 'vitest'
import { atlasLayout } from './scanViews'
import { outlineMatch, readChecks } from './scanChecks'
import { edgeBlend } from './scanTiles'
import { detailLayout, detailSample, depthBuffer } from './scanTiles'
import type { Portrait } from './scanPortrait'

describe('multi-view texture detail', () => {
  it('magnifies assigned face texels with space for filtering and bounded sampling', async () => {
    const { tightenCrop } = await import('./scanTiles')
    const area = {
      left: 40,
      top: 120,
      sx: 1.4,
      sy: 2,
      width: 400,
      height: 500
    }
    const crop = tightenCrop(area, [85, 200, 150, 360])
    expect(crop.sx).toBeGreaterThan(area.sx)
    expect(crop.sx).toBeLessThanOrEqual(3 * area.sx)
    expect(crop.sy).toBeGreaterThan(area.sy)
    expect((85 - crop.left) * crop.sx + 8).toBeGreaterThanOrEqual(7.9)
    expect((360 - crop.top) * crop.sy + 8).toBeLessThanOrEqual(area.height - 7.9)
    expect(tightenCrop(area, [0, 0, 0, 0])).toEqual(area)
  })
  it('retains head and both hands for every high-resolution angle within the existing atlas', () => {
    for (let n = 8; n <= 24; n++) {
      const { cols, rows, priorities } = atlasLayout(n, true)
      const { bodyHeight, regions } = detailLayout(4096, n, rows)
      expect(rows * bodyHeight).toBeGreaterThan(3050)
      expect(cols * rows).toBeGreaterThanOrEqual(n + priorities.length)
      const all = regions.flat()
      expect(all.length).toBe(3 * n)
      for (const [i, a] of all.entries()) {
        expect(a.x).toBeGreaterThanOrEqual(0)
        expect(a.y).toBeGreaterThanOrEqual(bodyHeight * rows)
        expect(a.x + a.side).toBeLessThanOrEqual(4096)
        expect(a.y + a.side).toBeLessThanOrEqual(4096)
        expect(a.side).toBeGreaterThanOrEqual(106)
        for (const b of all.slice(i + 1))
          if (a.x < b.x + b.side && b.x < a.x + a.side) expect(a.y + a.side <= b.y || b.y + b.side <= a.y).toBe(true)
      }
    }
  })
  it('filters within an observed patch, excluding transparent background and out-of-bounds samples', () => {
    const patch: Portrait = {
      size: 2,
      left: 3,
      top: 5,
      scale: 2,
      closeup: false,
      pixels: new Uint8ClampedArray([40, 60, 90, 255, 80, 90, 110, 255, 120, 120, 130, 255, 255, 0, 0, 0])
    }
    const rgb = new Float32Array(3)
    expect(detailSample(patch, 3.5, 5.5, rgb)).toBeCloseTo(0.75)
    expect([...rgb]).toEqual([80, 90, 110])
    expect(detailSample(patch, 3.75, 5.75, rgb)).toBe(0)
    expect(detailSample(patch, 2.8, 5, rgb)).toBe(0)
  })
  it('compares the projected surface with the capture and rejects invalid review angles', () => {
    const camera = {
      width: 4,
      height: 4,
      cx: 2,
      cy: 2,
      scale: 222,
      mask: new Uint8Array([0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0])
    }
    const depth = new Float32Array(16).fill(-10)
    depth.fill(0.2, 5, 7)
    depth[9] = 0
    expect(outlineMatch(depth, camera, 4)).toBeCloseTo(0.75)
    const value = [
      { angle: 25, overlap: 0.8 },
      { angle: -80, overlap: 0.72 }
    ]
    expect(readChecks(value, 2)).toEqual(value)
    expect(readChecks(value, 3)).toBeUndefined()
    expect(readChecks([{ angle: NaN, overlap: 1 }], 1)).toBeUndefined()
    expect(readChecks([{ angle: 12, overlap: 1.2 }], 1)).toBeUndefined()
  })
  it('only softens shared borders between photographs and never outside the chart', () => {
    const ids = new Uint32Array([0, 1, 2, 2, 1, 3, 3, 1, 4])
    const seam = edgeBlend(ids, new Uint8Array([0, 1, 1]), 5)
    expect([...seam]).toEqual([0, 1, 1, 0, 0])
  })
  it('rejects a background surface behind the interior of a large foreground triangle', () => {
    const u = new Float32Array([1, 18, 10, 2, 17, 10]),
      v = new Float32Array([1, 1, 19, 1, 1, 18])
    const z = new Float32Array([0.06, 0.06, 0.06, 0.01, 0.01, 0.01])
    const ids = new Uint32Array([0, 1, 2, 5, 4, 3])
    const buf = depthBuffer(20, u, v, z, ids)
    expect(buf[9 * 20 + 10]).toBeCloseTo(0.06)
    expect(buf[19 * 20 + 19]).toBeLessThan(-1)
  })
})
