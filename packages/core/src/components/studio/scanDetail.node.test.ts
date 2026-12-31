import { describe, expect, it } from 'vitest'
import type { Camera } from './scanSurface'
import { faceDepth, subdivideHead, sampleFace, fitApex } from './scanFace'
import { portraitWarp, matchCloseups, balancePortrait } from './scanPortrait'
import { coherentViews, atlasLayout } from './scanViews'
it('reserves bounded full-resolution crops in front, left, right order', () => {
  for (let n = 8; n <= 24; n++) {
    const { cols, rows, priorities } = atlasLayout(n, true)
    expect(priorities.length).toBe(cols * rows - n)
    expect(new Set(priorities).size).toBe(priorities.length)
    expect(priorities[0]).toBe(0)
    expect(atlasLayout(n, false).priorities.length).toBe(0)
  }
  expect(atlasLayout(16, true).priorities).toEqual([0, 15])
})
it('retains the apex of a rounded feature without introducing ripples on a sloping surface', () => {
  const points = [-12, -6, 0, 6, 12].flatMap((x) =>
    [-12, -6, 0, 6, 12].map((y) => ({ x, y, z: 0.12 - 0.000032 * (x * x + y * y) + 0.00015 * y }))
  )
  const depths = points.map((p) => p.z)
  for (let x = -5; x <= 5; x++) {
    const fit = sampleFace(points, depths, x, 0, 0.001)!
    expect(Math.abs(fit.depth - (0.12 - 0.000032 * x * x))).toBeLessThan(0.00085)
  }
})
it('keeps a steady depth gradient between sparse, slanted cheek landmarks', () => {
  const points = [-24, -7, 11, 24].flatMap((x) =>
    [-12, 0, 15].map((y) => ({ x, y, z: 0.102 + x * 0.00072 + y * 0.00015 }))
  )
  const depths = points.map((p) => p.z)
  for (let x = -15; x <= 15; x++) {
    const result = sampleFace(points, depths, x, 0, 0.001)!
    expect(Math.abs(result.depth - (0.102 + 0.00072 * x))).toBeLessThan(0.0007)
  }
  expect(sampleFace(points, depths, 90, 90, 0.001)).toBeUndefined()
  expect(sampleFace([points[0]], [0.1], -24, -12, 0.001)?.depth).toBeCloseTo(0.1)
})
it('corrects a lighting gradient without blurring portrait detail or filling transparency', () => {
  const size = 128
  const pixels = new Uint8ClampedArray(size * size * 4)
  const colors = pixels.slice()
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = 4 * (y * size + x)
      pixels.set([80 + x / 2, 160, 100, 255], i)
      colors.set([120 + (x % 2) * 15, 150, 110, x === 5 ? 0 : 255], i)
    }
  const input = pixels.slice()
  balancePortrait(
    { pixels, width: size, height: size },
    { pixels: colors, size, left: 0, top: 0, scale: 1, closeup: true }
  )
  for (const x of [12, 90]) {
    const i = 4 * (size * 66 + x)
    expect(Math.abs(colors[i] - input[i])).toBeLessThan(13)
    expect(colors[i + 1]).toBeGreaterThan(155)
    expect(colors[i + 4] - colors[i]).toBeGreaterThanOrEqual(14)
  }
  expect([...colors.slice(20, 24)]).toEqual([135, 150, 110, 0])
})

it('assigns unordered face references once each and rejects duplicate angles', () => {
  function face(angle: number) {
    const frame = camera(angle)
    for (const [i, x] of [
      [234, -0.08],
      [454, 0.08],
      [1, 0]
    ]) {
      frame.face![i] = { x: x * Math.cos(angle), y: 0, z: x * Math.sin(angle) }
    }
    return frame
  }
  const candidates = [face(0), face(0.38), face(0.82), face(-0.75), face(-0.33)]
  const source = (angle: number) => face(angle).face!
  expect(matchCloseups(candidates, [source(-0.6), source(0.04), source(0.45)])).toEqual([3, 0, 1])
  expect(() => matchCloseups(candidates, [source(0), source(0.06)])).toThrow(/angle/)
  expect(() => matchCloseups(candidates, [source(0), source(0.45), source(0.4)])).toThrow(/angle/)
  expect(() => matchCloseups(candidates.slice(0, 3), [source(0), source(-0.45)])).toThrow(/angle/)
})

function camera(angle: number, noise = 0) {
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  const img = Array.from({ length: 468 }, (_, i) => {
    const x = ((i % 17) - 8) * 0.009,
      y = 0.78 - Math.floor(i / 17) * 0.007,
      z = i === 1 ? 0.13 : 0.09
    const focal = 600 / (1 - (x * sin + z * cos) / 3.5)
    return {
      x: 400 + (x * cos - z * sin) * focal + (i === 32 ? noise : 0),
      y: 600 - focal * y,
      z: i === 1 ? 0 : 18
    }
  })
  return {
    cos,
    sin,
    scale: 600,
    distance: 3.5,
    cx: 400,
    cy: 600,
    face: img
  } as Camera
}
describe('full turn detail', () => {
  it('triangulates depth relative to a fixed nose, ignoring a bad view', () => {
    const front = camera(0)
    const result = faceDepth([front, camera(-0.77), camera(0.58), camera(0.69, 170)], 0.13)
    expect(result.views).toBeGreaterThan(1)
    expect(result.depth[32]).toBeCloseTo(0.09, 2)
    expect(result.depth[1]).toBeCloseTo(0.13, 5)
    expect(faceDepth([front, front], 0.13).views).toBe(1)
  })
  it('uses stereo parallax to correct a recessed nose only with agreement across the face', () => {
    const c = [camera(0), camera(-0.78), camera(0.39), camera(0.8)]
    expect(fitApex(c, 0.119)).toBeCloseTo(0.13, 2)
    expect(fitApex(c, 0.14)).toBeCloseTo(0.13, 2)
    expect(fitApex(c.slice(0, 2), 0.119)).toEqual(0.119)
    c[1].face![1].x += 50
    expect(fitApex(c, 0.119)).toEqual(0.119)
  })
  it('subdivides the head while preserving a closed boundary at the neck', () => {
    const mesh = {
      positions: new Float32Array([-0.07, 1.69, 0.01, 0.07, 1.66, 0.01, 0, 1.62, 0.12, 0, 1.3, 0.02]),
      indices: new Uint32Array([0, 1, 2, 1, 0, 3, 1, 3, 2, 2, 3, 0])
    }
    subdivideHead(mesh)
    expect(mesh.indices.length).toBeGreaterThan(12)
    const edges = new Set<string>()
    for (let i = 0; i < mesh.indices.length; i++) {
      const a = mesh.indices[i],
        b = mesh.indices[i % 3 === 2 ? i - 2 : i + 1]
      expect(a).not.toBe(b)
      expect(edges.has(a + ',' + b)).toBe(false)
      edges.add(a + ',' + b)
    }
    for (const e of edges) expect(edges.has(e.split(',').reverse().join(','))).toBe(true)
  })
  it('maps a high resolution portrait under translation, rotation and scale', () => {
    const p = camera(0).face!
    const mapped = p.map(({ x, y }) => ({
      x: 2 * x - 0.24 * y + 40,
      y: 0.24 * x + 2 * y - 120,
      z: 0
    }))
    const warp = portraitWarp(p, mapped)
    const [x, y] = warp(397, 170)
    expect(x).toBeCloseTo(2 * 397 - 0.24 * 170 + 40, 2)
    expect(y).toBeCloseTo(0.24 * 397 + 2 * 170 - 120, 2)
  })
  it('keeps coherent texture patches without switching to an occluded view', () => {
    const indices = new Uint32Array([0, 1, 2, 1, 3, 2, 4, 5, 6])
    const id = coherentViews(indices, [
      new Float32Array([1, 0.97, 0.97, 0.96, 0, 0, 0]),
      new Float32Array([0.2, 0.97, 0.97, 1, 1, 1, 1])
    ])
    expect([...id]).toEqual([0, 0, 1])
  })
})
