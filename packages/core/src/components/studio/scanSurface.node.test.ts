import { describe, it, expect } from 'vitest'
import { calibrate, carve, projectDown, validateLimbs, type Frame } from './scanSurface'
import { paint } from './scanTexture'

// A tapering object with a deep step at the waist. No avatar, template or model files.
function turn(radius: number, direction = 1): Frame[] {
  return Array.from({ length: 12 }, (_, i) => {
    const angle = (direction * i * Math.PI) / 6,
      width = 144,
      height = 240
    const mask = new Uint8Array(width * height)
    const pixels = new Uint8ClampedArray(mask.length * 4)
    const span = Math.hypot(radius * Math.cos(angle), 0.14 * Math.sin(angle))
    for (let y = 13; y < 227; y++) {
      const r = 120 * span * (y < 100 ? 1 : 0.55)
      for (let x = 0; x < width; x++) {
        const k = y * width + x
        if (Math.abs(x - 72) < r) mask[k] = 1
        pixels.set(mask[k] ? [i * 20, 100, 40, 255] : [255, 0, 255, 255], k * 4)
      }
    }
    const pose = Array.from({ length: 33 }, (_, j) => {
      const dx = j % 2 ? 0.19 : -0.19
      return { x: 72 + 120 * dx * Math.cos(angle), y: j < 13 ? 62 : 120, z: -120 * dx * Math.sin(angle), visibility: 1 }
    })
    return { width, height, mask, pixels, pose }
  })
}

describe('360° surface reconstruction', () => {
  it('triangulates measured landmarks and recovers different non-human surfaces from just silhouettes', () => {
    for (const r of [0.28, 0.36]) {
      const { cameras, joints } = calibrate(turn(r, -1), 6)
      expect(joints[11][0]).toBeCloseTo(0.19, 1)
      expect(joints[12][0]).toBeCloseTo(-0.19, 1)
      const shape = carve(cameras, 0.018)
      expect(shape.indices.length).toBeGreaterThan(1000)
      const extents = [0, 0, 0]
      for (let k = 0; k < shape.positions.length; k += 3) {
        const [x, y, z] = shape.positions.subarray(k, k + 3)
        const part = y > 1 ? 0 : 1
        if ((y > 0.4 && y < 0.8) || y > 1.25) extents[part] = Math.max(extents[part], Math.abs(x))
        extents[2] = Math.max(extents[2], Math.abs(z))
      }
      expect(extents[0]).toBeCloseTo(r, 1)
      expect(extents[1]).toBeCloseTo(r * 0.55, 1)
      expect(extents[2]).toBeCloseTo(0.14, 1)
      const painted = paint(shape, cameras, 1024)
      expect(painted.uv.every((f) => f >= 0 && f <= 1)).toBe(true)
      expect(painted.indices.length).toEqual(shape.indices.length)
      expect(painted.indices.every((f) => f < painted.positions.length / 3)).toBe(true)
      const palette = new Set<number>()
      for (let k = 0; k < painted.pixels.length; k += 4) {
        if (painted.pixels[k + 2]) palette.add(painted.pixels[k + 2])
      }
      expect([...palette]).toEqual([40])
    }
  })
  it('corrects uneven camera speed when several independent spans agree', () => {
    const frames = turn(0.4)
    for (const [i, frame] of frames.entries()) {
      const a = (i * Math.PI) / 6 + (i === 3 ? 0.17 : i === 9 ? -0.17 : 0)
      for (const [j, p] of frame.pose.entries()) {
        const x = (j % 2 ? 1 : -1) * (j >= 13 && j <= 16 ? 0.36 : 0.19)
        p.x = 72 + (120 * x * Math.cos(a)) / (1 - (x * Math.sin(a)) / 6)
        p.z = -120 * x * Math.sin(a)
      }
    }
    const { cameras } = calibrate(frames, 6)
    expect(cameras[3].cos).toBeCloseTo(-Math.sin(0.17), 1)
    expect(cameras[9].cos).toBeCloseTo(-Math.sin(0.17), 1)
  })

  it('recovers the direction of uneven turns with sideways drift and occluded far wrists', () => {
    for (const direction of [1, -1]) {
      const frames = turn(0.39, direction)
      for (const [i, frame] of frames.entries()) {
        const a = direction * ((i * Math.PI) / 6 + 0.46 * Math.sin((i * Math.PI) / 6))
        const drift = Math.round(9 * Math.sin((i * Math.PI) / 3))
        frame.mask.copyWithin(Math.max(0, drift), Math.max(0, -drift))
        for (const [j, p] of frame.pose.entries()) {
          const x = (j % 2 ? 1 : -1) * (j === 15 || j === 16 ? 0.42 : j === 13 || j === 14 ? 0.32 : 0.18)
          p.x = 72 + drift + 120 * x * Math.cos(a)
          p.z = -120 * x * Math.sin(a)
          if (j === 16 && i === 2) p.visibility = 0.08
        }
      }
      const { cameras, joints } = calibrate(frames, 5)
      expect(Math.abs(cameras[2].cos)).toBeLessThan(0.22)
      expect(Math.abs(cameras[10].cos)).toBeLessThan(0.22)
      expect(Math.abs(joints[15][2] - joints[16][2])).toBeLessThan(0.08)
    }
  })

  it('uses the lowest stacked camera to project nearby toes and far heels', () => {
    const { cameras } = calibrate(turn(0.39), 1.3)
    const front = cameras[0]
    expect(front.verticalScale).toBeGreaterThan(110)
    expect(projectDown(0.8, front.scale * 1.25, front.verticalScale)).toBeGreaterThan(0.8 * front.verticalScale!)
    expect(projectDown(0.8, front.scale * 0.85, front.verticalScale)).toBeLessThan(0.8 * front.verticalScale!)
    expect(projectDown(0.3, front.scale * 1.25, front.verticalScale)).toBeCloseTo(0.3 * front.verticalScale!)
  })

  it('prevents small matting gaps from cutting a hollow through a neck without filling the texture mask', () => {
    const views = turn(0.19)
    for (const view of views)
      for (let y = 35; y < 50; y++) for (let x = 70; x < 75; x++) view.mask[y * view.width + x] = 0
    const { cameras } = calibrate(views, 6)
    const { positions } = carve(cameras, 0.012)
    const neck = []
    for (let i = 0; i < positions.length; i += 3)
      if (positions[i + 1] > 1.5 && positions[i + 1] < 1.56) neck.push(Math.hypot(positions[i], positions[i + 2]))
    expect(Math.min(...neck)).toBeGreaterThan(0.095)
    expect(views[0].mask[40 * views[0].width + 72]).toBe(0)
  })

  it('rejects a connected torso if carving lost the wrists', () => {
    const front = turn(0.28)[0]
    front.pose[15].x = 134
    const { cameras } = calibrate(turn(0.28), 4)
    expect(() => validateLimbs(carve(cameras, 0.018), { ...cameras[0], pose: front.pose })).toThrow(/wrist/)
  })

  it('rejects repeated front views and cropped frames', () => {
    const views = turn(0.32)
    expect(() =>
      calibrate(
        views.map(() => views[0]),
        4
      )
    ).toThrow(/turn|back/)
    views[5].mask.fill(1)
    expect(() => calibrate(views, 4)).toThrow(/frame|cropped/)
  })
})

it('keeps the same fabric colour around a full orbit with auto exposure and white-balance jumps', () => {
  const frames = turn(0.32)
  for (const [index, frame] of frames.entries()) {
    const angle = (index * Math.PI) / 6
    const gain = 2 ** (0.34 * Math.sin(angle) + (index % 2 ? 0.1 : -0.1))
    const tint = 2 ** (0.09 * Math.cos(angle))
    for (let i = 0; i < frame.mask.length; i++) {
      if (!frame.mask[i]) continue
      frame.pixels.set([Math.round(134 * gain * tint), Math.round(103 * gain), Math.round((78 * gain) / tint)], 4 * i)
    }
  }
  const { cameras } = calibrate(frames, 6)
  const shape = carve(cameras, 0.015)
  const { pixels } = paint(shape, cameras, 1024)
  // Include rear charts, projected edges, seam fills and the radiance pass.
  const errors: number[] = []
  for (let k = 0; k < pixels.length; k += 4) {
    if (pixels[k] || pixels[k + 1] || pixels[k + 2])
      errors.push(Math.max(Math.abs(pixels[k] - 134), Math.abs(pixels[k + 1] - 103), Math.abs(pixels[k + 2] - 78)))
  }
  expect(errors.length).toBeGreaterThan(60000)
  expect(errors.sort((a, b) => a - b)[Math.floor(0.95 * errors.length)]).toBeLessThan(5)
})

it('keeps a single fabric tone through opposing top-to-bottom lighting gradients on the final atlas', () => {
  const frames = turn(0.32)
  for (const [index, frame] of frames.entries()) {
    for (let y = 0; y < frame.height; y++) {
      const stops = (index % 2 ? -0.18 : 0.18) * ((2 * (y + 0.5)) / frame.height - 1)
      for (let x = 0; x < frame.width; x++) {
        const k = y * frame.width + x
        if (frame.mask[k]) frame.pixels.set([154 * 2 ** stops, 93 * 2 ** stops, 67 * 2 ** stops, 255], 4 * k)
      }
    }
  }
  const { cameras } = calibrate(frames, 6)
  const shape = carve(cameras, 0.015)
  const { pixels } = paint(shape, cameras, 1024)
  const errors: number[] = []
  for (let k = 0; k < pixels.length; k += 4) {
    if (pixels[k] || pixels[k + 1] || pixels[k + 2])
      errors.push(Math.max(Math.abs(pixels[k] - 154), Math.abs(pixels[k + 1] - 93), Math.abs(pixels[k + 2] - 67)))
  }
  expect(errors.length).toBeGreaterThan(60000)
  expect(errors.sort((a, b) => a - b)[Math.floor(0.95 * errors.length)]).toBeLessThan(4)
})
