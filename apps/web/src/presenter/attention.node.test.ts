import { test, expect } from 'vitest'
import { Attention } from './attention'
import { actors } from './turn'

test.each(actors)('%s listens, acknowledges a phrase pause, and reorients after thinking', (actor) => {
  const rig = new Attention(actor)
  const listen = Array.from({ length: 190 }, (_, i) => rig.step('Listening', 0.01, i < 160 ? 0.12 : 0, false))
  expect(listen[130].lean).toBeGreaterThan(0.025)
  expect(listen[189].pitch).toBeGreaterThan(listen[130].pitch + 0.015)
  const thinking = Array.from({ length: 40 }, () => rig.step('Thinking', 0.01, 0, false))
  expect(Math.abs(thinking[39].focusX)).toBeGreaterThan(0.2)
  const speech = Array.from({ length: 60 }, () => rig.step('Speaking', 0.01, 0, false))
  expect(Math.abs(speech[59].focusX)).toBeLessThan(0.001)
  const quiet = rig.step('Listening', 0.01, 0, true)
  expect(Math.abs(quiet.rise) + Math.abs(quiet.lean) + Math.abs(quiet.focusX) + Math.abs(quiet.roll)).toBe(0)
})
