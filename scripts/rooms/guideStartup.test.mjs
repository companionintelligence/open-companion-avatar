import { test, expect, vi } from 'vitest'
import { checkGuideHealth, guideStartup } from './guideStartup.mjs'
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

test('a one-shot browser check can outlast the turn deadline while a worker starts', async () => {
  const pending = Promise.withResolvers()
  const gate = guideStartup(pending.promise, true)
  const probe = vi.fn()
  const deadlines = []
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const controller = new AbortController()
    deadlines.push({ ms, controller })
    return controller.signal
  })
  try {
    const result = checkGuideHealth(gate, false, signal, probe)
    for (const deadline of deadlines) if (deadline.ms <= 35_000) deadline.controller.abort()
    expect(probe).not.toHaveBeenCalled()
    pending.resolve()
    await result
    expect(deadlines.map((d) => d.ms)).toEqual([60_000, 35_000])
    expect(probe).toHaveBeenCalledOnce()
    expect(probe.mock.calls[0][0].aborted).toBe(false)
  } finally {
    timeout.mockRestore()
  }
})

test('reuse only an overlapping warmup and cancel a disconnected health check', async () => {
  const pending = Promise.withResolvers()
  const gate = guideStartup(pending.promise, true)
  const probe = vi.fn()
  const visitor = new AbortController()
  const left = checkGuideHealth(gate, false, visitor.signal, probe)
  const overlap = checkGuideHealth(gate, true, signal, probe)
  visitor.abort()
  await expect(left).rejects.toMatchObject({ name: 'AbortError' })
  pending.resolve()
  await overlap
  expect(probe).not.toHaveBeenCalled()
  await checkGuideHealth(gate, true, signal, probe)
  expect(probe).toHaveBeenCalledOnce()
})
