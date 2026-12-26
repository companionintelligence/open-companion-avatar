import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { twice } from './twice'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it.each([
  ['at once', 0, 1],
  ['at the second try', 1, 2]
])('brings what comes %s', async (_, lost, asked) => {
  const load = vi.fn(async () => {
    if (load.mock.calls.length <= lost) throw new Error('lost')
    return 'here'
  })
  const loaded = twice(load)
  await vi.advanceTimersByTimeAsync(5000)
  expect(await loaded).toBe('here')
  expect(load).toHaveBeenCalledTimes(asked)
})

it('waits before it asks again, and gives up after that', async () => {
  const load = vi.fn(async () => {
    throw new Error('lost')
  })
  const given = expect(twice(load)).rejects.toThrow('lost')
  await vi.advanceTimersByTimeAsync(1000)
  expect(load).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(60_000)
  await given
  expect(load).toHaveBeenCalledTimes(2)
})
