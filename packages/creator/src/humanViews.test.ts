import { expect, it } from 'vitest'
import { corroborate, selectCharts } from './humanCharts'
import { measureCoverage } from './humanCoverage'
import { hull, sampleHeight } from './humanHull'
import { prepare, type Photo } from './humanMask'

// A simple continuous solid with arms angled forward and shins behind the
// hip plane. Every angle gets its own exact mask, including held-out angles.
function pose(angle: number): Photo {
  const width = 320,
    height = 440
  const alpha = new Uint8Array(width * height)
  const c = Math.cos(angle),
    s = Math.sin(angle)
  for (let row = 0; row < 400; row++) {
    const y = (row + 0.5) / 400
    const offset = (419 - row) * width
    function disc(x: number, z: number, r: number) {
      const centre = width / 2 + 400 * (c * x - s * z)
      alpha.fill(255, offset + Math.round(centre - r * 400), offset + Math.round(centre + r * 400))
    }
    if (y > 0.43 && y < 0.84) disc(0, 0, 0.098)
    if (y >= 0.84) disc(0, 0.005, 0.055)
    for (const side of [-1, 1]) {
      if (y < 0.47) disc(side * (0.069 - y * 0.04), -0.04 + y * 0.11, 0.034)
      if (y > 0.39 && y < 0.82) {
        const t = (0.82 - y) / 0.43
        disc(side * (0.084 + 0.14 * t), t * 0.075, 0.026)
      }
    }
  }
  return { pixels: { width, height, data: new Uint8ClampedArray(width * height * 4) } as ImageData, alpha }
}

it('keeps the measured sagittal offsets of wrists and ankles on unseen oblique views', () => {
  const photos = Array.from({ length: 16 }, (_, i) => pose((i * Math.PI) / 8))
  const mesh = hull(prepare(photos.filter((_, i) => i % 2 === 0)), 140)
  const observed = prepare(photos.filter((_, i) => i % 2 === 1))
  observed.forEach((view, i) => {
    const angle = ((2 * i + 1) * Math.PI) / 8
    view.c = Math.cos(angle)
    view.s = Math.sin(angle)
  })
  try {
    const scores = measureCoverage(mesh, observed)
    expect(Math.min(...scores)).toBeGreaterThan(0.9)
    const p = mesh.attributes.position
    const hands: number[] = [],
      shins: number[] = []
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getX(i)) > 0.18 && p.getY(i) < 0.46) hands.push(p.getZ(i))
      if (p.getY(i) < 0.07) shins.push(p.getZ(i))
    }
    const mean = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length
    expect(mean(hands)).toBeGreaterThan(0.055)
    expect(mean(shins)).toBeLessThan(-0.024)
  } finally {
    mesh.dispose()
  }
})

it('accounts for parallax near the feet without shifting the front or head portraits', () => {
  const frames = Array.from({ length: 8 }, (_, i) => pose((i * Math.PI) / 4))
  const [front, , side] = prepare(frames, false, 1.75 / 1.3)
  expect(sampleHeight(front, 0, 0.05, 0.04)).toBe(0.05)
  expect(sampleHeight(side, 0.07, 0.89, 0.03)).toBe(0.89)
  expect(sampleHeight(side, 0.07, 0.05, 0)).toBeLessThan(sampleHeight(side, -0.07, 0.05, 0))
})

it('rejects a bright occluder when two alternative sources agree and preserves ambiguous views', () => {
  const n = 6
  const samples = new Uint8Array(3 * n * 4)
  const scores = new Float32Array(3 * n)
  for (let i = 0; i < 3; i++) {
    scores.set([0.91, 0.84, 0.82, -1, -1, -1], i * n)
    samples.set([250, 249, 253, 1, 67, 60, 76, 1], i * n * 4)
  }
  const fit = () => selectCharts([0, 1, 2], scores, n)[0]
  const original = scores.slice()
  corroborate(scores, n, samples)
  expect(scores).toEqual(original)
  expect(fit()).toBe(0)
  for (let i = 0; i < 3; i++) samples.set([69, 64, 83, 1], i * n * 4 + 8)
  corroborate(scores, n, samples)
  expect(fit()).toBe(1)
})
