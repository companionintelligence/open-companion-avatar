import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { preparePool } from './preparePool.mjs'

const model = 'qwen4:35b-a3b'
const meta = {
  status: 200,
  served: 'museum-test',
  backend: 'ollama',
  reported: model,
  id: 'receipt'
}
const token = { model, message: { content: 'Ready' } }
const done = { model, done: true, done_reason: 'stop' }
const signal = new AbortController().signal

beforeEach(() => {
  vi.stubEnv('AVATAR_EXPECTED_NODE', 'museum-test')
})
afterEach(() => {
  vi.unstubAllEnvs()
})

test('uses a fresh synthetic session and returns no generated text or request ID', async () => {
  const sessions = new Set()
  for (let i = 0; i < 2; i++) {
    const result = await preparePool({
      signal,
      ask(input, active) {
        expect(active).toBe(signal)
        sessions.add(input.session)
        expect(input.messages).toEqual([{ role: 'user', content: 'Respond with just the word ready.' }])
        return [{ meta }, token, done]
      }
    })
    expect(result).toEqual({ served: meta.served, model })
  }
  expect(sessions.size).toBe(2)
})
test.each(
  [
    [{ meta: { ...meta, served: 'other' } }, token, done],
    [{ meta: { ...meta, backend: 'other' } }, token, done],
    [{ meta: { ...meta, id: '' } }, token, done],
    [{ meta }, { ...token, model: 'other' }, done],
    [{ meta }, token],
    [{ meta }, done],
    [token, done],
    [{ meta }, token, { ...done, done_reason: 'length' }],
    [{ meta }, token, done, token],
    [{ meta }, token, { error: 'broken' }, done]
  ].map((rows) => ({ rows }))
)('fails closed on an unverified warmup %#', async ({ rows }) => {
  await expect(preparePool({ signal, ask: () => rows })).rejects.toThrow()
})
test('never starts after cancellation', async () => {
  const ask = vi.fn()
  await expect(preparePool({ signal: AbortSignal.abort(), ask })).rejects.toThrow()
  expect(ask).not.toHaveBeenCalled()
})

test('can warm the selected exhibit without sending any visitor history or another room', async () => {
  const room = { id: 'one', label: 'Tape hall', guide: { setting: 'A rack', topics: [] }, things: [] }
  const ask = vi.fn(() => [{ meta }, token, done])
  const rooms = [{ id: 'two', label: 'Unselected hall' }, room]
  await preparePool({ signal, ask, rooms, startRoom: 'one' })
  const { messages } = ask.mock.calls[0][0]
  expect(messages).toHaveLength(2)
  expect(messages[0]).toMatchObject({ role: 'system', content: expect.stringContaining('Tape hall') })
  expect(messages[0].content).not.toContain('Unselected hall')
  expect(messages[1]).toEqual({ role: 'user', content: 'Respond with just the word ready.' })
  await expect(preparePool({ signal, ask, rooms, startRoom: 'absent' })).rejects.toThrow('Unknown museum')
  expect(ask).toHaveBeenCalledTimes(1)
})
