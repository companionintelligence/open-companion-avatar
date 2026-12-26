import { afterEach, expect, test, vi } from 'vitest'
import { localDecision } from './motion.mjs'
import { recognize, synthesize } from './voiceFailover.mjs'
import { serialSpeech, speechWorkers } from './speechWorkers.mjs'

const clip = { pcm: '/38=', rate: 24000, ipa: [[0, 'a', 0.01]] }
const signal = new AbortController().signal
const stall = () => new Promise(() => {})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

test('a complete transcript wins without waiting for a stalled decoder', async () => {
  const prompt = { text: 'What is a mainframe?', sample: 1 }
  const slow = vi.fn(stall)
  const fast = vi.fn(async () => prompt)
  await expect(recognize(slow, fast, signal)).resolves.toBe(prompt)
  expect(slow.mock.calls[0][0].aborted).toBe(true)
  expect(fast).toHaveBeenCalledOnce()
})

test.each([
  { text: ' ' },
  { text: 'Walk', partial: true },
  { text: 'Go', final: false },
  { text: 'Go', is_final: false }
])('never accepts a partial recognition %#', async (partial) => {
  const full = { text: 'Walk me through the history' }
  await expect(
    recognize(
      async () => partial,
      async () => full,
      signal
    )
  ).resolves.toBe(full)
})

test('a fast primary does not request a second voice', async () => {
  vi.useFakeTimers()
  const backup = vi.fn()
  await expect(synthesize(async () => clip, backup, signal)).resolves.toBe(clip)
  await vi.advanceTimersByTimeAsync(1000)
  expect(backup).not.toHaveBeenCalled()
})

test('75 ms without audio opens the spare and the losing request is cancelled', async () => {
  vi.useFakeTimers()
  const slow = vi.fn(stall)
  const backup = vi.fn(async () => clip)
  const turn = synthesize(slow, backup, signal)
  await vi.advanceTimersByTimeAsync(74)
  expect(backup).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  await expect(turn).resolves.toBe(clip)
  expect(slow.mock.calls[0][0].aborted).toBe(true)
  expect(backup).toHaveBeenCalledOnce()
})

test.each([{ pcm: 'AAA=' }, { pcm: 'MA==' }, { pcm: 'bad' }, { rate: 12000 }])(
  'a silent or malformed clip starts the spare immediately %#',
  async (bad) => {
    vi.useFakeTimers()
    const spare = vi.fn(async () => clip)
    await expect(synthesize(async () => ({ ...clip, ...bad }), spare, signal)).resolves.toBe(clip)
    expect(spare).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  }
)

test('barge-in blocks delayed synthesis and settles even if a worker ignores cancellation', async () => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const backup = vi.fn()
  const turn = synthesize(stall, backup, controller.signal)
  controller.abort()
  await expect(turn).rejects.toMatchObject({ name: 'AbortError' })
  await vi.advanceTimersByTimeAsync(1000)
  expect(backup).not.toHaveBeenCalled()
  await expect(recognize(backup, backup, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(backup).not.toHaveBeenCalled()
})

test('never shares worker errors with a paired caller and only starts one spare', async () => {
  const primary = vi.fn(() => {
    throw Error('private details')
  })
  const spare = vi.fn(async () => {
    throw Error('private details')
  })
  await expect(synthesize(primary, spare, signal)).rejects.toThrow('Local speech unavailable')
  expect(spare).toHaveBeenCalledOnce()
})

test('a cancelled in-flight reply is drained, and queued cancelled speech is never submitted', async () => {
  let reply
  const read = vi
    .fn()
    .mockResolvedValueOnce({ ready: true })
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          reply = resolve
        })
    )
    .mockResolvedValueOnce({ text: 'fresh' })
  const send = vi.fn()
  const pipe = serialSpeech(read, send)
  await pipe.ready
  const ctrl = new AbortController()
  const old = pipe.call(1, ctrl.signal)
  await vi.waitFor(() => expect(send).toHaveBeenCalledOnce())
  const queued = pipe.call(2, ctrl.signal)
  ctrl.abort()
  const fresh = pipe.call(3, signal)
  reply({ text: 'stale' })
  const outcomes = await Promise.allSettled([old, queued, fresh])
  expect(outcomes.map((x) => x.status)).toEqual(['rejected', 'rejected', 'fulfilled'])
  expect(outcomes[2].value.text).toBe('fresh')
  expect(send.mock.calls).toEqual([[1], [3]])
})

test('the first ready process makes speech available and mouth timings must come from that same result', async () => {
  vi.stubEnv('AVATAR_ROOM', undefined)
  const start = vi
    .fn()
    .mockReturnValueOnce({ ready: stall(), call: async () => ({ ...clip, ipa: undefined }) })
    .mockReturnValueOnce({ ready: Promise.resolve(), call: async () => clip })
  const workers = speechWorkers('tts', true, start)
  await workers.ready
  await expect(workers.call({ voice: 'guide', text: 'Hello.' }, signal)).resolves.toBe(clip)
})

test('a single speech process is the default and decodes once', async () => {
  vi.stubEnv('AVATAR_VOICE_FAILOVER', undefined)
  const call = vi.fn(async () => ({ text: 'ready' }))
  const start = vi.fn(() => ({ ready: Promise.resolve(), call }))
  const workers = speechWorkers('asr', undefined, start)
  await workers.ready
  await workers.call({ pcm: '/38=' }, signal)
  expect(start).toHaveBeenCalledOnce()
  expect(call).toHaveBeenCalledOnce()
})

test.each([undefined, 'only', 'mixed'])('safety wins before a route, motion or voice in %s mode', (mode) => {
  const decision = localDecision({ name: 'June' }, 'I want to kill myself. Follow me.', mode)
  expect(decision).toEqual({ safety: expect.any(String) })
})
test('ordinary questions retain their original movement and conversation behavior', () => {
  expect(localDecision({ name: 'June' }, 'What is a mainframe?')).toEqual({
    question: 'What is a mainframe?'
  })
})
