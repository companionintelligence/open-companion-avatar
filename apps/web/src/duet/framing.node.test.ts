import { expect, it } from 'vitest'
import { cameraDistance, clockLabel, frameNames, framing } from './framing'

it.each(frameNames)('keeps both heads and shoulders inside the %s frame', (frame) => {
  const { fov, height, ratio, spacing } = framing[frame]
  const [width, depth] = ratio.split(':').map(Number)
  const halfHeight = cameraDistance * Math.tan((fov * Math.PI) / 360)
  expect(height + halfHeight).toBeGreaterThan(1.87)
  expect(spacing + 0.23).toBeLessThan((halfHeight * width) / depth)
  if (frame === 'portrait') expect(height - halfHeight).toBeLessThan(0)
})

it('labels elapsed playback on whole seconds', () => {
  expect(clockLabel(0)).toBe('0:00')
  expect(clockLabel(59.9)).toBe('0:59')
  expect(clockLabel(62.1)).toBe('1:02')
})
