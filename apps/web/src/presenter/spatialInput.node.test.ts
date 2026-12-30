import { expect, it } from 'vitest'
import { floorPoint, frontOf } from './spatialInput'
import { initialMode } from './usePresence'

const head = { x: 1, y: 1.62, z: 2 }
it('uses the tracked origin and rejects unreliable headings', () => {
  expect(frontOf(head, { x: 0.8, y: 0.6, z: 0 })).toEqual([3.2, 0, 2])
  expect(frontOf(head, { x: 0, y: 1, z: 0 })).toBeNull()
})
it('moves only to nearby, clear floor directions in front of the ray', () => {
  const ray = { x: 0, y: -0.5, z: -1 }
  expect(floorPoint({ ...head, y: 1 }, ray, head)).toEqual([1, 0, 0])
  for (const y of [0, 1, -0.03, -0.19, -2, NaN]) expect(floorPoint(head, { ...ray, y }, head)).toBeNull()
})
it('does not allow the presentation selector to choose any worker', () => {
  expect(initialMode('?mode=flat')).toBe('flat')
  expect(initialMode('?mode=holo')).toBe('holo')
  expect(initialMode('?mode=dedicated&actor=other')).toBe('studio')
  expect(initialMode('')).toBe('studio')
})
