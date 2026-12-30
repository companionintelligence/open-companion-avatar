import { test, expect, vi } from 'vitest'
import { guideStartup } from './guideStartup.mjs'
import { makeGuide } from './guide.mjs'

const signal = new AbortController().signal

test.each(['model', 'speech'])('reports starting until %s is ready, and isolates cancellation', async (slow) => {
  const delayed = Promise.withResolvers()
  const gate = guideStartup(slow === 'speech' && delayed.promise, slow === 'model' && delayed.promise)
  const cancel = new AbortController()
  const visitor = gate.wait(cancel.signal)
  const connected = gate.wait(signal)
  expect(gate.state).toBe('starting')
  cancel.abort()
  await expect(visitor).rejects.toMatchObject({ name: 'AbortError' })
  expect(gate.state).toBe('starting')
  delayed.resolve()
  await connected
  expect(gate.state).toBe('ready')
  await expect(gate.wait(AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
})

test('a failed startup blocks existing and new visitors without passing through provider details', async () => {
  const pending = Promise.withResolvers()
  const gate = guideStartup(true, pending.promise)
  const waiting = gate.wait(signal)
  pending.reject(Error('provider details'))
  await expect(waiting).rejects.toThrow('Guide startup failed')
  expect(gate.state).toBe('failed')
  await expect(gate.wait(signal)).rejects.toThrow('Guide startup failed')
})

test('local safety remains available while both workers are loading', async () => {
  const pending = Promise.withResolvers()
  const gate = guideStartup(pending.promise, pending.promise)
  const ask = vi.fn(async (_, __, signal) => gate.wait(signal))
  const reply = await makeGuide([{ id: 'room' }], ask)(
    { room: 'room', session: 'session', question: 'I want to kill myself' }, signal
  )
  expect(reply.served).toBe('local-safety')
  expect(ask).not.toHaveBeenCalled()
  pending.resolve()
  await gate.ready
})
