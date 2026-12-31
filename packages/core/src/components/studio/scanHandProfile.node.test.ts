import { Vector3 } from 'three'
import { expect, it } from 'vitest'
import { centerDigits, fingerRadii, handViews, nailColor, nailProfile, projectHand } from './scanHandProfile'
import type { Camera } from './scanSurface'

it('retains an observed nail tint across independent dorsal views without copying an occlusion or the palm', () => {
  const hand = [new Vector3(0, 1, 0)]
  for (let d = 0; d < 5; d++) for (const y of [0.91, 0.875, 0.852, 0.83]) hand.push(new Vector3((d - 2) * 0.022, y, 0))
  const cameras: Camera[] = [-0.3, 0.25, 0.6, Math.PI].map((angle) => ({
    cx: 120,
    cy: 120,
    cos: Math.cos(angle),
    sin: Math.sin(angle),
    width: 240,
    height: 240,
    scale: 900,
    distance: 4,
    pose: [],
    mask: new Uint8Array(240 * 240).fill(1),
    pixels: new Uint8ClampedArray(240 * 240 * 4)
  }))
  const samples = cameras.map((c, frame) => {
    const points = hand.map((p) => projectHand(p, c).slice(0, 2))
    for (let i = 0; i < c.mask.length; i++) {
      const x = i % 240,
        y = Math.floor(i / 240)
      const nail = Math.abs(x - points[12][0]) < 5 && y > points[11][1] + 4 && y < points[12][1] - 2
      const tint = frame === 2 ? [44, 80, 191, 255] : [156, 29, 55, 255]
      c.pixels.set(nail ? tint : [152, 101, 83, 255], i * 4)
    }
    return { points, frame, side: 0, quality: 0.9 }
  })
  const views = handViews(hand, cameras, samples),
    dorsal = new Vector3(0, 0, 1)
  expect(nailColor(hand, 11, dorsal, views)).toEqual([156, 29, 55])
  expect(nailColor(hand, 7, dorsal, views)).toBeUndefined()
  expect(nailColor(hand, 11, dorsal, [views[0], views[0]])).toBeUndefined()
  expect(nailColor(hand, 11, dorsal, [views[0], views[2], views[3]])).toBeUndefined()
})

it('curves the shared nail bed at the sides and preserves a broader thumb with a distinct free edge', () => {
  const centre = nailProfile(0.25, 1, false)
  expect(centre.bed).toBeGreaterThan(nailProfile(0.25, 0.78, false).bed)
  expect(nailProfile(0.5, 0.65, true).bed).toBeGreaterThan(nailProfile(0.5, 0.65, false).bed)
  expect(nailProfile(0.81, 1, false).rim).toBeGreaterThan(0.9)
  expect(nailProfile(0.17, 1, false).cuticle).toBeGreaterThan(0.98)
  expect(nailProfile(0.8, -1, false).bed).toBe(0)
  expect(nailProfile(1, 1, false).bed).toBe(0)
})

// A matte of a broad middle finger and a narrower ring finger, with
// one low-confidence image where those two widths are reversed.
it('measures each digit from multiple local edges, discounting inconsistent and occluded views', () => {
  const hand = [new Vector3(0, 1, 0)]
  for (let d = 0; d < 5; d++) for (const y of [0.92, 0.88, 0.852, 0.83]) hand.push(new Vector3((d - 2.5) * 0.023, y, 0))
  const cameras: Camera[] = []
  const samples = [0.93, 0.87, 0.14].map((quality, frame) => {
    const camera: Camera = {
      width: 320,
      height: 320,
      scale: 1200,
      distance: 4,
      cos: 1,
      sin: 0,
      verticalScale: 1050,
      cx: 148 + frame * 5,
      cy: 180,
      pose: [],
      pixels: new Uint8ClampedArray(320 * 320 * 4),
      mask: new Uint8Array(320 * 320)
    }
    cameras.push(camera)
    const points = hand.map((p) => projectHand(p, camera).slice(0, 2))
    const broad = frame === 2 ? 13 : 9,
      narrow = frame === 2 ? 9 : 13
    for (let i = 0; i < camera.mask.length; i++) {
      const x = i % 320,
        y = Math.floor(i / 320)
      const inside = y < points[9][1] || Math.abs(x - points[broad][0]) < 14 || Math.abs(x - points[narrow][0]) < 8
      // Alternate silhouette edges and high-contrast clothing edges.
      if (inside || frame === 1) camera.mask[i] = 1
      camera.pixels.set(inside ? [112, 80, 62, 255] : [0, 0, 50, 255], 4 * i)
    }
    return { quality, frame, side: 0, points }
  })
  const views = handViews(hand, cameras, samples)
  const prior = fingerRadii(hand, [])
  expect(fingerRadii(hand, views.slice(0, 1))).toEqual(prior)
  const actual = fingerRadii(hand, views)
  expect(actual[2][0]).toBeGreaterThan(prior[2][0] + 0.0007)
  expect(actual[3][0]).toBeLessThan(prior[3][0] - 0.001)
  expect(actual[2][0] - actual[3][0]).toBeGreaterThan(0.0035)
  expect(actual[1]).toEqual(prior[1])
  // The ring-finger landmark is two pixels left of centre and ends
  // three pixels before the visible end of the pad.
  for (const { points, frame } of samples.slice(0, 2)) {
    const camera = cameras[frame]
    for (let y = points[16][1] + 3; y < camera.height; y++)
      for (let x = 0; x < camera.width; x++) {
        const i = Math.floor(y) * camera.width + x
        camera.mask[i] = 0
      }
    for (let k = 13; k <= 16; k++) points[k][0] -= 2
  }
  const observations = handViews(hand, cameras, samples.slice(0, 2))
  const single = centerDigits(hand, observations.slice(0, 1))
  expect(single[0].points).toEqual(samples[0].points)
  const corrected = centerDigits(hand, observations)
  for (const [frame, { points, disparity }] of corrected.entries()) {
    const before = samples[frame].points
    expect(points[16][0]).toBeGreaterThan(before[16][0] + 1)
    expect(points[16][1]).toBeGreaterThan(before[16][1] + 1)
    expect(disparity[16][0] - observations[frame].disparity[16][0]).toBeCloseTo(points[16][0] - before[16][0])
    expect(points[0]).toEqual(before[0])
    expect(points[8]).toEqual(before[8])
  }
})
