import { afterEach, expect, it, vi } from 'vitest'
import { voice } from '../ensemble/voices'
import type { Face } from './pocket'
import { clauses, replySpeech } from './replySpeech'

vi.mock('@ci-avatar/core', () => import('../../../../packages/core/src/services/llm/models/proxyOpening'))
vi.mock('../ensemble/voices', () => ({ voice: vi.fn() }))
afterEach(() => vi.resetAllMocks())

it('emits the opening before the reply is done and flushes a tail exactly once', () => {
  const split = clauses()
  expect(split('Call Dr.')).toEqual([])
  expect(split(' Gray at 10:')).toEqual([])
  expect(split('30. Then check **the')).toEqual(['Call Dr. Gray at 10:30.'])
  expect(split(' map**', true)).toEqual(['Then check the map'])
  expect(split('', true)).toEqual([])
})

it('preserves numeric tokens, punctuation and long words across token boundaries', () => {
  const split = clauses()
  const text = 'Prices are 1,200.99 today. Pick the bright yellow flowers from the window before you leave for home.'
  const parts = Array.from(text)
    .flatMap((c) => split(c))
    .concat(split('', true))
  expect(parts.join(' ')).toBe(text)
  expect(parts[0]).toBe('Prices are 1,200.99 today.')
  const long = 'z'.repeat(97)
  expect(clauses()(long, true)).toEqual([long])
})

it('limits synthesis to one ahead and serializes playback', async () => {
  const ends: (() => void)[] = []
  const speak = vi.fn(() => new Promise<void>((resolve) => ends.push(resolve)))
  const face = { usesPhonon: true, speak, stop: vi.fn(), destroy: vi.fn() }
  vi.mocked(voice).mockImplementation(async () => new ArrayBuffer(123))
  const q = replySpeech(face, 'sasha', false, vi.fn(), new AbortController().signal, vi.fn())
  q.push('One idea.')
  await vi.waitFor(() => expect(speak).toHaveBeenCalledTimes(1))
  const middle = 'Another '.repeat(13).trim() + ' now'
  q.push(' ' + middle)
  q.push(' Last one.')
  const done = q.finish()
  await vi.waitFor(() => expect(voice).toHaveBeenCalledTimes(2))
  expect(speak).toHaveBeenCalledTimes(1)
  ends.shift()!()
  await vi.waitFor(() => expect(voice).toHaveBeenCalledTimes(3))
  ends.shift()!()
  await vi.waitFor(() => expect(speak).toHaveBeenCalledTimes(3))
  ends.shift()!()
  await done
  expect(speak.mock.calls.map((call) => (call as unknown[])[0])).toEqual(['One idea.', middle, 'Last one.'])
})

it('stops active speech and drops prepared and future phrases on interruption', async () => {
  const face = { usesPhonon: true, speak: vi.fn(() => new Promise<void>(() => {})), stop: vi.fn(), destroy: vi.fn() }
  vi.mocked(voice).mockResolvedValue(new ArrayBuffer(123))
  const controller = new AbortController()
  const q = replySpeech(face, 'jane', false, vi.fn(), controller.signal, vi.fn())
  q.push('The first sentence. The next one.', true)
  await vi.waitFor(() => expect(face.speak).toHaveBeenCalledOnce())
  controller.abort()
  q.push('Never play this.')
  await q.finish()
  expect(face.speak).toHaveBeenCalledOnce()
  expect(face.stop).toHaveBeenCalledOnce()
})

it('does not speak only the tail of an answer after playback fails', async () => {
  const speak = vi.fn().mockRejectedValueOnce(new Error('Failed playback')).mockResolvedValue(undefined)
  const face = { usesPhonon: true, speak, stop: vi.fn(), destroy: vi.fn() }
  const notice = vi.fn()
  vi.mocked(voice).mockResolvedValue(new ArrayBuffer(123))
  const q = replySpeech(face, 'jane', false, vi.fn(), new AbortController().signal, notice)
  q.push('Do not forget. Bring water.')
  await q.finish()
  expect(speak).toHaveBeenCalledOnce()
  expect(notice).toHaveBeenCalledOnce()
})

it('hands the renderer the very same following WAV that playback will consume', async () => {
  const spoken = vi.fn<Face['speak']>(async () => {})
  const face = { usesPhonon: true, speak: spoken, stop: vi.fn(), destroy: vi.fn() }
  vi.mocked(voice).mockImplementation(async () => new ArrayBuffer(123))
  const q = replySpeech(face, 'sasha', false, vi.fn(), new AbortController().signal, vi.fn())
  q.push('Morning coffee. Fresh every day.', true)
  await q.finish()
  expect(spoken).toHaveBeenCalledTimes(2)
  expect(await spoken.mock.calls[0][2]?.wav).toBe(spoken.mock.calls[1][1])
  expect(spoken.mock.calls[1][2]).toBeUndefined()
  expect(voice).toHaveBeenCalledTimes(2)
})
