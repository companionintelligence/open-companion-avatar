import { Vector3 } from 'three'
import { expect, it } from 'vitest'
import { alignHand, balanceDigits, fitHandExtent } from './scanHandFit'
import { projectHand, type HandView } from './scanHandProfile'
import type { Camera } from './scanSurface'

function fixture() {
  const hand = [new Vector3(0.4, 1, 0)]
  for (let d = 0; d < 5; d++)
    for (const y of [0.92, 0.86, 0.82, 0.8]) hand.push(new Vector3(0.4 + (d - 2) * 0.02, y, 0))
  const radii = Array.from({ length: 5 }, () => [0.008, 0.008, 0.008])
  const target = new Vector3(0.406, 1, 0.004)
  const cameras: Camera[] = [0, 0.4, 0.8, Math.PI, Math.PI - 0.4, Math.PI - 0.8].map((angle) => {
    const c: Camera = {
      width: 720,
      height: 500,
      mask: new Uint8Array(720 * 500),
      pixels: new Uint8ClampedArray(),
      pose: [],
      cx: 360,
      cy: 250,
      scale: 710,
      distance: 6,
      cos: Math.cos(angle),
      sin: Math.sin(angle)
    }
    const [x, , scale] = projectHand(target, c)
    const end = projectHand(new Vector3(target.x, 0.83, target.z), c)[1]
    for (let y = 0; y < end; y++)
      for (let u = Math.round(x - 0.03 * scale); u < x + 0.03 * scale; u++) c.mask[y * c.width + u] = 1
    return c
  })
  return { hand, cameras, radii }
}

it('uses independent exposed contours to correct an overlong hand without shifting the wrist or knuckles sideways', () => {
  const { hand, cameras } = fixture()
  const gap = hand[17].distanceTo(hand[5])
  const wrist = hand[0].clone()
  expect(fitHandExtent(hand, cameras)).toBe(true)
  expect(hand[0]).toEqual(wrist)
  expect(hand[0].distanceTo(hand[12])).toBeGreaterThan(0.17)
  expect(hand[0].distanceTo(hand[12])).toBeLessThan(0.19)
  expect(hand[17].distanceTo(hand[5])).toBeCloseTo(gap, 6)
})

it('turns the hand towards measured finger silhouettes while preserving its wrist, angles and lengths', () => {
  const { hand, cameras, radii } = fixture()
  const againstClothes = hand.map((p) => p.clone())
  const axis = new Vector3(0, 0, 1)
  const target = hand.map((p) => p.clone().sub(hand[0]).applyAxisAngle(axis, 0.066).add(hand[0]))
  for (const c of cameras) {
    c.mask.fill(0)
    for (let d = 0; d < 5; d++)
      for (let k = 0; k < 100; k++) {
        const i = d * 4 + 1
        const [u, v, scale] = projectHand(target[i].clone().lerp(target[i + 3], k / 99), c)
        const r = 0.008 * scale
        for (let y = Math.floor(v - r); y < v + r; y++)
          for (let x = Math.floor(u - r); x < u + r; x++) {
            if ((x - u) ** 2 + (y - v) ** 2 <= r * r) c.mask[y * c.width + x] = 1
          }
      }
  }
  alignHand(hand, radii, cameras)
  expect(hand[0]).toEqual(target[0])
  expect(hand[12].distanceTo(target[12])).toBeLessThan(0.004)
  expect(hand[7].distanceTo(hand[8])).toBeCloseTo(0.02, 6)
  // The same hand projected over dark trousers. Both belong to the
  // body matte, so the registered local colour must distinguish them.
  const color = [154, 98, 72]
  const views: HandView[] = cameras.map((c) => {
    c.pixels = new Uint8ClampedArray(c.width * c.height * 4)
    for (let i = 0; i < c.mask.length; i++) c.pixels.set(c.mask[i] ? [...color, 255] : [32, 44, 56, 255], i * 4)
    c.mask.fill(1)
    return { c, points: [], disparity: [], color, quality: 0.95, limit: 22 }
  })
  alignHand(againstClothes, radii, cameras, views)
  expect(againstClothes[12].distanceTo(target[12])).toBeLessThan(0.004)
})

it('ignores moving footage, cropped or merged silhouettes and isolated detections', () => {
  const { hand, cameras, radii } = fixture()
  const before = hand.map((p) => p.clone())
  for (const c of cameras.slice(2)) c.moving = true
  alignHand(hand, radii, cameras)
  expect(fitHandExtent(hand, cameras)).toBe(false)
  for (const c of cameras) {
    c.moving = false
    c.mask.fill(1)
  }
  alignHand(hand, radii, cameras)
  expect(fitHandExtent(hand, cameras)).toBe(false)
  expect(hand).toEqual(before)
})

it('shares soft digit length evidence while preserving each hand’s own pose and refusing extreme disagreements', () => {
  const { hand: a } = fixture(),
    { hand: b } = fixture()
  for (let i = 6; i < 9; i++) b[i].lerp(b[5], 0.2)
  b[12].lerp(b[9], 0.8)
  const before = b[12].clone()
  balanceDigits(a, b)
  expect(a[8].y).toBeGreaterThan(0.8)
  expect(b[8].y).toBeLessThan(0.824)
  expect(a[8].y).toBeLessThan(b[8].y)
  expect(b[12]).toEqual(before)
  expect(a[5]).toEqual(b[5])
})
