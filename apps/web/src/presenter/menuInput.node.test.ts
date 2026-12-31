import { expect, it } from 'vitest'
import { choosePointer, HandPresses, releaseAction } from './menuInput'

it('prefers a hand over a menu button even when the active hand reaches the floor first', () => {
  const floor = { source: 'left', priority: 1 }
  const menu = { source: 'right', priority: 3 }
  expect(choosePointer(floor, menu, 'left')).toBe(menu)
  expect(choosePointer(menu, floor, 'left')).toBe(menu)
  const other = { source: 'left', priority: 3 }
  expect(choosePointer(menu, other, 'left')).toBe(other)
  expect(choosePointer(other, menu, 'left')).toBe(other)
})

it('preserves a mode pinch when its release ray slips just below the strip', () => {
  expect(releaseAction('Flat', undefined, 0.089)).toBe('Flat')
  expect(releaseAction('Holo', undefined, 0.08)).toBe('Holo')
  expect(releaseAction('Flat', undefined, 0.4)).toBeUndefined()
  expect(releaseAction('Holo', 'Holo', 0)).toBe('Holo')
})

it('never retargets a pinch or infers microphone, send or exit from a near miss', () => {
  for (const action of ['Talk', 'Send', 'Stop', 'Exit']) {
    expect(releaseAction(action, undefined, 0.01)).toBeUndefined()
    expect(releaseAction('Flat', action, 0.01)).toBeUndefined()
    expect(releaseAction(action, action, 0.02)).toBe(action)
  }
  expect(releaseAction('Talk', 'Send', 0)).toBeUndefined()
})

it('does not turn the other hand’s in-flight pinch into an unguarded talk selection', () => {
  const held = new HandPresses<object, string>()
  const left = {}, right = {}
  held.start(right, 'Flat')
  held.start(left, null)
  expect(held.get(left)).toBeNull()
  expect(releaseAction(held.get(right)!, 'Talk', 0)).toBeUndefined()
  held.cancel()
  expect(held.get(right)).toBeNull()
  held.end(right)
  expect(held.get(right)).toBeUndefined()
  held.start(right, 'Talk')
  expect(held.get(right)).toBe('Talk')
})
