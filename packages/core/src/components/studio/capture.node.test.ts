import { describe, expect, it } from 'vitest'
import { measureBody, combineBody } from './bodyFit'
import { validateCapture, turnTime } from './capture'
import { isDesign, mapWidth, mapHeight, shirtWidth, shirtHeight, start } from './design'

it('samples every frame once even when WebM timestamps round to milliseconds', () => {
  const ticks = Array.from({ length: 16 }, (_, i) => Math.round((i * 1000) / 3))
  const selected = ticks.map((_, i) => {
    const t = turnTime(i, 16, 5.333)
    expect(t).toBeLessThan(5.333)
    return ticks.filter((tick) => tick <= t * 1000).length - 1
  })
  expect(selected).toEqual(ticks.map((_, i) => i))
})

// Generated masks keep the test independent of a particular person, camera
// or installation of WebGL. Use different colors outside the silhouette.
function fixture() {
  const width = 256,
    height = 512
  const mask = new Float32Array(width * height)
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < mask.length; i++) {
    const y = i / width / height,
      inside = Math.abs((i % width) - 128) <= 40
    if (inside) mask[i] = 1
    data.set(inside ? [20, y < 0.5 ? 60 : 110, 170, 255] : [255, 255, 255, 255], 4 * i)
  }
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.09, z: 0, visibility: 1 }))
  for (const [i, x, y] of [
    [11, 0.18, 0.21],
    [13, 0.21, 0.35],
    [15, 0.24, 0.49],
    [23, 0.09, 0.5],
    [25, 0.09, 0.7],
    [27, 0.1, 0.9],
    [29, 0.1, 0.92],
    [31, 0.1, 0.94]
  ]) {
    points[i] = { x: 0.5 + x, y, z: 0, visibility: 1 }
    points[i + 1] = { x: 0.5 - x, y, z: 0, visibility: 1 }
  }
  return { image: { width, height, data } as ImageData, points, mask }
}

describe('Multi-view capture', () => {
  it('samples up to sixteen video frames within a 24-view budget', () => {
    const jpg = new File([], 'p.jpg', { type: 'image/jpeg' })
    const clip = new File([], 'clip.webm', { type: 'video/webm' })
    expect(validateCapture([jpg])).toBe(0)
    expect(validateCapture([clip])).toBe(16)
    expect(validateCapture([clip, ...Array(11).fill(jpg)])).toBe(13)
    expect(() => validateCapture([clip, clip])).toThrow('one video')
    expect(() => validateCapture(Array(13).fill(jpg))).toThrow('12 files')
    expect(() => validateCapture([new File([], 'external.url')])).toThrow()
    expect(() => validateCapture([{ type: 'video/mp4', size: 81 * 1024 * 1024 } as File])).toThrow('80 MB')
  })
  it('isolates clothing, uses profiles for depth, and bounds imported measurements', () => {
    const { image, mask, points } = fixture()
    const front = measureBody(image, points, mask)!
    points[11].z = 0.75
    const profile = measureBody(image, points, mask)!
    expect(combineBody([profile])).toBeUndefined()
    const result = combineBody([front, profile])!
    expect(result).toMatchObject({
      top: '#143caa',
      bottom: '#146eaa',
      shoes: '#146eaa',
      body: { fronts: 1, profiles: 1 }
    })
    expect(result.body.depth).toBeGreaterThan(0)
    expect(combineBody([front])?.body.depth).toBe(0)
    expect(result.body.shirt).toHaveLength(shirtWidth * shirtHeight * 4)
    expect(atob(result.body.shirt!)).not.toContain(String.fromCharCode(255))
    const fit = {
      chin: 0,
      eyeSize: 0,
      noseWidth: 0,
      mouthWidth: 0,
      lipHeight: 0,
      mouthLevel: 0,
      browLevel: 0,
      pixels: 'A'.repeat(mapWidth * mapHeight * 4),
      views: 3,
      body: result.body
    }
    expect(isDesign({ ...start, fit })).toBe(true)
    for (const patch of [
      { shirt: 'a' },
      { fronts: 0 },
      { profiles: 24 },
      { waist: -101 },
      { arms: 1.2 },
      { video: 'test' }
    ])
      expect(isDesign({ ...start, fit: { ...fit, body: { ...result.body, ...patch } } })).toBe(false)
    expect(isDesign({ ...start, fit: { ...fit, views: 90 } })).toBe(false)
    mask.fill(0)
    expect(measureBody(image, points, mask)).toBeUndefined()
  })
  it('ignores cropped, twisted and incomplete bodies', () => {
    const { image, mask, points } = fixture()
    expect(measureBody(image, points.slice(0, 21), mask)).toBeUndefined()
    ;[points[11], points[12]] = [points[12], points[11]]
    expect(measureBody(image, points, mask)).toBeUndefined()
    ;[points[11], points[12]] = [points[12], points[11]]
    points[27].y = points[28].y = 1.1
    expect(measureBody(image, points, mask)).toBeUndefined()
  })
})
