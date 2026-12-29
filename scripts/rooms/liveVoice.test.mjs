import { webGuide } from './webGuide.mjs'
import { beforeEach, afterEach, expect, test, vi } from 'vitest'
import { voiceGuide } from './liveVoice.mjs'
import { guideModel } from './guide.mjs'

beforeEach(() => { vi.stubEnv('AVATAR_EXPECTED_NODE', 'museum-test') })
afterEach(() => { vi.unstubAllEnvs() })

const rooms = [{ id: 'gallery', label: 'Tape room', things: [], guide: { setting: '1960s', topics: [] } }]
const input = { room: 'gallery', session: 'alice', question: 'What moves here?' }
const verified = {
  meta: { id: 'probe', reported: guideModel, served: 'museum-test', status: 200, backend: 'ollama' }
}
const token = (content, done = false) => ({ model: guideModel, message: { content }, done })
const signal = new AbortController().signal

test('starts the first phrase before the end of generation and commits only complete replies', async () => {
  const calls = []
  const rows = []
  async function* ask(request) {
    calls.push(request)
    yield verified
    yield token('Watch the reels. The')
    expect(rows.at(-1)).toMatchObject({ text: 'Watch the reels.', audio: 'watch the reels.' })
    yield token(' tape moves.', true)
  }
  const run = voiceGuide(rooms, { ask, speak: async (text) => text.toLowerCase() })
  const emit = (row) => rows.push(row)
  await run(input, emit, signal)
  expect(rows.map((r) => r.text).filter(Boolean)).toEqual(['Watch the reels.', 'The tape moves.'])
  expect(rows.at(-1)).toMatchObject({ live: true, done: true, requestId: 'probe', served: 'museum-test' })
  await run(input, emit, signal)
  expect(calls[1].session).toEqual(calls[0].session)
  expect(calls[1].messages[2]).toEqual({ role: 'assistant', content: 'Watch the reels. The tape moves.' })
  await run({ ...input, session: 'bob' }, emit, signal)
  expect(calls[2].messages).toHaveLength(2)
})

test('aborts before emitting cancelled audio and excludes the failed question from history', async () => {
  const abort = new AbortController()
  const calls = []
  async function* ask(request) {
    calls.push(request)
    yield verified
    yield token('Watch the tape.', true)
  }
  const rows = []
  const run = voiceGuide(rooms, {
    ask,
    speak: async () => {
      abort.abort()
      return 'audio'
    }
  })
  const emit = (row) => rows.push(row)
  await expect(run(input, emit, abort.signal)).rejects.toThrow()
  expect(rows).toEqual([{ route: verified.meta }])
  await run(input, emit, signal)
  expect(calls[1].messages).toHaveLength(2)
})

test.each([
  [{ meta: { ...verified.meta, served: 'other' } }, token('Hi.', true)],
  [{ meta: { ...verified.meta, id: '' } }, token('Hi.', true)],
  [verified, { ...token('Hi.', true), model: 'other' }],
  [verified, { ...token('Hi.', true), done_reason: 'length' }],
  [verified, { ...token('Hi.', true), done_reason: 'cancelled' }],
  [verified, token('Bad\u0000input', true)],
  [verified, token('<think>hidden</think>', true)],
  [verified, token('An incomplete phrase')]
])('rejects a bad route or malformed output before speech %#', async (first, last) => {
  const speak = vi.fn()
  const run = voiceGuide(rooms, {
    ask: async function* () {
      yield first
      yield last
    },
    speak
  })
  const emit = vi.fn()
  await expect(run(input, emit, signal)).rejects.toThrow()
  expect(speak).not.toHaveBeenCalled()
  expect(emit.mock.calls.some(([r]) => r.done)).toBe(false)
})

test('keeps urgent requests local and does not send them to speech or inference', async () => {
  const speak = vi.fn()
  const ask = vi.fn()
  const emit = vi.fn()
  const run = voiceGuide(rooms, { speak, ask })
  await run({ ...input, question: 'I am going to kill myself' }, emit, signal)
  expect(emit).toHaveBeenCalledWith(
    expect.objectContaining({ done: true, served: 'local-safety', live: false })
  )
  expect(ask).not.toHaveBeenCalled()
  expect(speak).not.toHaveBeenCalled()
})

test('serializes concurrent galleries and cancels a waiting visitor without inference', async () => {
  const events = []
  let release
  const waiting = new Promise((resolve) => {
    release = resolve
  })
  async function* ask({ messages }) {
    const question = messages.at(-1).content
    events.push('start ' + question)
    yield verified
    await waiting
    yield token('Watch the tape.', true)
    events.push('end ' + question)
  }
  const run = voiceGuide(rooms, { ask, speak: async () => 'audio' })
  const visit = (question, s = signal) => run({ ...input, session: question, question }, vi.fn(), s)
  const cancel = new AbortController()
  const all = Promise.allSettled([visit('A'), visit('B', cancel.signal), visit('C')])
  await Promise.resolve()
  expect(events).toEqual(['start A'])
  cancel.abort()
  release()
  expect((await all).map((v) => v.status)).toEqual(['fulfilled', 'rejected', 'fulfilled'])
  expect(events).toEqual(['start A', 'end A', 'start C', 'end C'])
})

test('SSE starts before the final token, keeps word spacing and records only complete turns', async () => {
  const rows = []
  const calls = []
  async function* ask(request) {
    calls.push(request.messages)
    yield verified
    yield token('Watch the reels. The')
    expect(rows.at(-1)).toEqual({ type: 'chunk', content: 'Watch the reels.' })
    if (calls.length === 1) throw Error('Lost connection')
    yield token(' tape moves.', true)
  }
  const run = webGuide(rooms, { ask })
  const send = (row, meta) => {
    expect(meta.id).toBe('probe')
    rows.push(row)
  }
  await expect(run(input, send, signal)).rejects.toThrow('Lost connection')
  expect(rows).toHaveLength(1)
  rows.length = 0
  await run(input, send, signal)
  expect(calls[1]).toHaveLength(2)
  expect(rows.map(r => r.content).join('')).toBe('Watch the reels. The tape moves.')
  expect(rows.at(-1)).toEqual({ type: 'done' })
  await run(input, send, signal)
  expect(calls[2][2]).toEqual({ role: 'assistant', content: 'Watch the reels. The tape moves.' })
})

test('no browser text from the wrong worker', async () => {
  async function* ask() {
    yield { meta: { ...verified.meta, served: 'wrong' } }
    yield token('Should never be heard.', true)
  }
  const send = vi.fn()
  await expect(webGuide(rooms, { ask })(input, send, signal)).rejects.toThrow()
  expect(send).not.toHaveBeenCalled()
})
