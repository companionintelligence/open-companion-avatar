import { expect, it } from 'vitest'
import { jawWithAperture } from './lipAperture'

const frame = { width: 960, height: 540 }
const front = { x: 0, y: 0 }
const weak = { jawOpen: 0.018 }

function lips(opening = 0.12, angle = 0, width = 80) {
  const c = Math.cos(angle) * width,
    s = Math.sin(angle) * width
  const point = (x: number, y: number) => ({
    x: 0.5 + (c * x - s * y) / frame.width,
    y: 0.5 + (s * x + c * y) / frame.height,
  })
  const points = []
  points[61] = point(-0.5, 0)
  points[291] = point(0.5, 0)
  points[13] = point(0, 0)
  points[14] = point(0, opening)
  points[82] = point(-0.12, 0)
  points[87] = point(-0.12, 0.8 * opening)
  points[312] = point(0.12, 0)
  points[317] = point(0.12, 0.8 * opening)
  return points
}

it('rescues weak jaw motion independently of scale, roll and image aspect ratio', () => {
  for (const angle of [0, -0.45, 0.6]) {
    for (const width of [32, 130]) {
      expect(jawWithAperture(weak, lips(0.12, angle, width), frame, front)).toBeCloseTo(0.096, 6)
    }
  }
  expect(jawWithAperture(weak, lips(0.45), frame, front)).toBeCloseTo(0.22)
  expect(jawWithAperture({ jawOpen: 0.16 }, lips(), frame, front)).toBe(0.16)
  expect(jawWithAperture({ jawOpen: 0.58 }, lips(), frame, front)).toBe(0.58)
})

it('leaves a neutral blink, lip seal, rounded mouth and foreshortened views alone', () => {
  expect(jawWithAperture({ jawOpen: 0, eyeBlinkLeft: 1 }, lips(0.03), frame, front)).toBe(0)
  for (const key of ['mouthClose', 'mouthPucker', 'mouthFunnel']) {
    expect(jawWithAperture({ ...weak, [key]: 0.8 }, lips(), frame, front)).toBe(weak.jawOpen)
  }
  for (const pose of [
    { x: -0.6, y: 0 },
    { x: 0, y: 0.8 },
    { x: 0, y: NaN },
  ]) {
    expect(jawWithAperture(weak, lips(), frame, pose)).toBe(weak.jawOpen)
  }
  expect(jawWithAperture(weak, lips(), frame, { x: 0, y: -0.525 })).toBeCloseTo(0.048)
})

it('rejects an isolated lip spike, missing, clipped, noisy or inverted landmarks', () => {
  const spike = lips(),
    invalid = lips(),
    clipped = lips()
  spike[87] = spike[82]
  invalid[317].y = NaN
  clipped[61].x = -0.1
  for (const points of [
    undefined,
    [],
    spike,
    invalid,
    clipped,
    lips(0.12, 0, 12),
    lips(-0.2),
    lips(0.8),
  ]) {
    expect(jawWithAperture(weak, points, frame, front)).toBe(weak.jawOpen)
  }
})
