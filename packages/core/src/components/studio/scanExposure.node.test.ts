import { expect, it } from 'vitest'
import { correctExposure, exposureGains } from './scanExposure'

function observations(factor: number) {
  const samples = Float32Array.from({ length: 1500 }, (_, k) => (72 + (k % 80)) * factor)
  return { samples, score: new Float32Array(500).fill(0.7) }
}

it('balances the wraparound edge, preserves different front and back materials and rejects obstructions', () => {
  const frames = [0.8, 1, 1.25, 1].map(observations)
  for (const [i, frame] of frames.entries()) {
    for (let k = 0; k < 500; k++) {
      // Only adjacent pairs see a given section of the coat.
      const section = Math.floor(k / 125)
      if (section !== i && (section + 1) % 4 !== i) frame.score[k] = 0
      if (section === 2) frame.samples[3 * k] *= 0.55
      if (i === 1 && k % 5 === 0) frame.samples.fill(80, k * 3, k * 3 + 3)
    }
  }
  const gains = exposureGains(frames)
  for (const [i, expected] of [1.25, 1, 0.8, 1].entries()) {
    for (const g of gains[i]) expect(Math.abs(g - expected)).toBeLessThan(0.01)
  }
  expect(
    exposureGains([...frames].reverse())
      .reverse()
      .flat()
  ).toEqual(gains.flat().map((g) => expect.closeTo(g, 6)))
})

it('ignores low-support, clipped and already balanced input including sub-quantisation differences', () => {
  const absent = observations(1.4)
  absent.score.fill(0, 3)
  const clipped = observations(1)
  clipped.samples.fill(255)
  const gains = exposureGains([observations(1), observations(1.004), absent, clipped])
  for (const gain of gains) expect(gain).toEqual([1, 1, 1])
})

it('corrects each colour layer once without changing alpha or invalid samples', () => {
  const views = [0.8, 1.25].map((factor) => {
    const make = () => new Uint8ClampedArray([120 * factor, 100 * factor, 80 * factor, 45])
    const patch = { pixels: make(), size: 1, top: 0, left: 0, scale: 1, closeup: true }
    const frame = observations(factor)
    frame.samples.fill(-1, 0, 3)
    return {
      ...frame,
      u: new Float32Array(frame.score.length).fill(8.5),
      sx: 1,
      left: 0,
      v: new Float32Array(frame.score.length),
      top: 0,
      sy: 1,
      view: { width: 1, height: 1, pixels: make(), portrait: patch, details: [patch] }
    }
  })
  correctExposure(views)
  for (const { samples, view } of views) {
    expect([...samples.slice(0, 3)]).toEqual([-1, -1, -1])
    for (const { pixels } of [view, view.portrait!]) {
      expect(pixels[3]).toBe(45)
      for (const [c, expected] of [120, 100, 80].entries()) expect(Math.abs(pixels[c] - expected)).toBeLessThan(2)
    }
  }
})

it('does not rebalance well aligned bright material to fit noise in deep shadow', () => {
  const a = observations(1)
  const b = observations(1)
  a.samples.fill(18)
  b.samples.fill(22)
  a.samples.fill(215, 1005)
  b.samples.fill(215, 1005)
  expect(exposureGains([a, b])).toEqual([
    [1, 1, 1],
    [1, 1, 1]
  ])
})

function gradientViews() {
  const height = 120
  return Array.from({ length: 8 }, (_, i) => {
    const samples = new Float32Array(3 * height * 20)
    const score = new Float32Array(height * 20)
    const v = new Float32Array(score.length)
    const pixels = new Uint8ClampedArray(4 * height)
    for (let y = 0; y < height; y++) {
      const gain = 2 ** ((i % 2 ? 1 : -1) * 0.16 * ((2 * (y + 0.5)) / height - 1))
      pixels.set([153 * gain, 95 * gain, 67 * gain, 180], 4 * y)
      for (let j = 0; j < 20; j++) {
        const k = 20 * y + j
        // Change material and fine detail, hold out 6-row bands.
        const color = (j % 2 ? 1 : 0.6) * gain
        samples.set([153 * color, 95 * color, 67 * color], 3 * k)
        v[k] = 8 + (y + 0.5 - i) * 2
        score[k] = y % 12 < 6 ? 0.75 : 0
      }
    }
    const patch = { pixels: pixels.slice(4 * 10, 4 * 11), size: 1, top: 10, left: 0, scale: 1, closeup: false }
    return {
      samples,
      score,
      u: new Float32Array(score.length).fill(8.5),
      sx: 1,
      left: 0,
      v,
      sy: 2,
      top: i,
      view: { pixels, width: 1, height, details: [patch] }
    }
  })
}

it('matches opposing exposure gradients at held-out heights without blurring material detail', () => {
  const views = gradientViews()
  correctExposure(views)
  for (const { samples, view } of views) {
    for (let y = 6; y < view.height; y += 12) {
      const k = 3 * y * 20
      expect(Math.abs(samples[k + 3] - 153)).toBeLessThan(3)
      expect(samples[k] / samples[k + 3]).toBeCloseTo(0.6, 5)
      expect(Math.abs(view.pixels[y * 4] - 153)).toBeLessThan(3)
      expect(view.pixels[y * 4 + 3]).toBe(180)
    }
    expect(view.details[0].pixels[0]).toEqual(view.pixels[40])
  }
})

it('leaves lighting unchanged with only a few co-visible samples', () => {
  const views = gradientViews()
  for (const { score } of views) score.fill(0, 3)
  const originals = views.map(({ view }) => view.pixels.slice())
  correctExposure(views)
  for (const [i, { view }] of views.entries()) expect(view.pixels).toEqual(originals[i])
})

it('keeps the original exposure limit across global and local corrections', () => {
  const views = gradientViews()
  for (const [i, { samples }] of views.entries()) {
    // Vary every other camera by a fraction of a stop on top of the gradient.
    for (let k = 0; k < samples.length; k++) samples[k] *= 2 ** (i % 2 ? 0.47 : -0.47)
  }
  const originals = views.map(({ samples }) => samples.slice())
  correctExposure(views)
  for (const [i, { samples }] of views.entries()) {
    const ratios = samples.map((x, j) => Math.abs(Math.log2(x / originals[i][j])))
    expect(Math.max(...ratios)).toBeLessThanOrEqual(0.55001)
  }
})

it('does not infer neutral lighting changes from a clipped colour channel', () => {
  const views = gradientViews()
  for (const [i, { samples }] of views.entries()) {
    for (let k = 0; k < samples.length; k += 3) samples.set([i % 2 ? 255 : 214, 68, 56], k)
  }
  const originals = views.map(({ view }) => view.pixels.slice())
  correctExposure(views)
  for (const [i, { view }] of views.entries()) expect(view.pixels).toEqual(originals[i])
})

it('corrects opposing cross-light on the shoulders and legs, including the same pixels in a detail crop', () => {
  const width = 96,
    height = 120
  const views = Array.from({ length: 8 }, (_, i) => {
    const score = new Float32Array(width * height)
    const samples = new Float32Array(score.length * 3)
    const pixels = new Uint8ClampedArray(score.length * 4)
    const u = new Float32Array(score.length)
    const v = new Float32Array(score.length)
    for (let k = 0; k < score.length; k++) {
      const x = k % width,
        y = Math.floor(k / width)
      const stop = 0.17 * (i % 2 ? -1 : 1) * (2 * ((x + 0.5) / width) - 1) * Math.cos((y / height) * Math.PI)
      const light = 2 ** stop
      const rgb = [150 * light, 110 * light, 80 * light]
      pixels.set([...rgb, 194], k * 4)
      samples.set(rgb, k * 3)
      // Adjacent cameras use different atlas transforms. Leave whole patches out of the fit.
      u[k] = 8 + (x + 0.5 - i) * 3
      v[k] = 8 + (y + 0.5 - i) * 2
      score[k] = x % 12 < 8 && y % 12 < 8 ? 0.8 : 0
    }
    const start = 4 * (9 * width + 81)
    const portrait = { pixels: pixels.slice(start, start + 4), size: 1, left: 81, top: 9, scale: 1, closeup: true }
    return { samples, score, u, v, sx: 3, sy: 2, left: i, top: i, view: { width, height, pixels, portrait } }
  })
  correctExposure(views)
  for (const { samples, view } of views) {
    for (const y of [9, 105]) {
      for (const x of [9, 81]) {
        const k = y * width + x
        expect(Math.abs(samples[3 * k] - 150)).toBeLessThan(3)
        expect(Math.abs(view.pixels[4 * k] - 150)).toBeLessThan(3)
        expect(view.pixels[4 * k + 3]).toBe(194)
      }
    }
    const start = 4 * (9 * width + 81)
    expect(view.portrait.pixels).toEqual(view.pixels.slice(start, start + 4))
  }
})

it('does not extrapolate the camera average into a disconnected image', () => {
  const views = gradientViews()
  const isolated = views.at(-1)!
  isolated.score.fill(0)
  const before = isolated.view.pixels.slice()
  correctExposure(views)
  expect(isolated.view.pixels).toEqual(before)
})
