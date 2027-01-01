import { test } from 'vitest'
import assert from 'node:assert/strict'
import { messages, stories, clauses, model } from './turn.mjs'
import { loadRoom, nativeRoom, room, primeRoom } from './room.mjs'
const headers = { 'x-companion-room': '1' }
test('Reject browser, missing and forwarded room requests on the loopback voice gateway', () => {
  assert.equal(nativeRoom(headers, null), true)
  for (const bad of [
    {},
    ...['origin', 'referer', 'sec-fetch-site', 'forwarded', 'x-forwarded-for', 'authorization'].map((k) => ({
      ...headers,
      [k]: 'unexpected'
    }))
  ]) {
    assert.equal(nativeRoom(bad, null), false)
  }
})
test('Require a separate gateway pass when a reverse proxy is in use', () => {
  const secret = 'a'.repeat(48)
  assert.equal(nativeRoom(headers, secret), false)
  assert.equal(nativeRoom({ ...headers, authorization: 'Bearer ' + 'x'.repeat(48) }, secret), false)
  assert.equal(nativeRoom({ ...headers, authorization: 'Bearer ' + secret }, secret), true)
  assert.equal(nativeRoom({ ...headers, origin: 'null', authorization: 'Bearer ' + secret }, secret), false)
})
test('Keep the native guide separate from browser stories and carry over previous turns', () => {
  assert.ok(!stories.some((s) => s.id === room.id))
  const context = messages(room, [['Where is Hub installed?', 'On your computer.']], 'Can I reuse mine?')
  assert.deepEqual(
    context.map((c) => c.role),
    ['system', 'user', 'assistant', 'user']
  )
  assert.match(context[0].content, /June/)
  assert.equal(context[2].content, 'On your computer.')
  assert.equal(context[3].content, 'Can I reuse mine?')
})
test('Reject an alternate host before emitting any native speech', async () => {
  const meta = { served: 'core-5', backend: 'ollama', id: 'test', reported: model, status: 200 }
  const rows = [{ meta }, { model, message: { content: 'Wrong host.' }, done: true }]
  await assert.rejects(clauses(rows, 'beta-max').next(), /Wrong serving node/)
})

test('Cold room preparation shares one verified session only once', async () => {
  let clock = 0
  const gateway = primeRoom(
    async () => 'first',
    () => clock
  )
  assert.equal(await gateway.pending, true)
  clock = 14_999
  assert.equal(gateway.take(), 'first')
  assert.equal(gateway.take(), undefined)
  const expired = primeRoom(
    async () => 'second',
    () => clock
  )
  await expired.pending
  clock += 15_000
  assert.equal(expired.take(), undefined)
})
test('A failed room preparation forces a fresh placement check', async () => {
  const gateway = primeRoom(async () => {
    throw Error('wrong host')
  })
  assert.equal(await gateway.pending, false)
  assert.equal(gateway.take(), undefined)
})

const onset = { session: 'visitor', speechStart: true }
const fresh = () => ({
  session: 'pool-session',
  allowSpeechStart: true,
  busy: false,
  expires: Date.now() + 60_000,
  history: [['sensitive', 'private']]
})
const loadMeta = {
  served: 'beta-max',
  backend: 'ollama',
  id: 'test',
  reported: model,
  status: 200
}
const loaded = { model, done: true, done_reason: 'load' }

test('The first onset loads only the model in the same pool session and never blocks a real turn', async () => {
  const turn = fresh()
  const ctrl = new AbortController()
  const calls = []
  async function* request(input, signal) {
    assert.equal(signal, ctrl.signal)
    calls.push(input)
    yield { meta: loadMeta }
    yield loaded
  }
  const hint = loadRoom(turn, onset, ctrl.signal, 'beta-max', request)
  assert.equal(turn.busy, false)
  await assert.rejects(loadRoom(turn, onset, ctrl.signal, 'beta-max', request), /Invalid room start/)
  assert.equal(await hint, true)
  assert.deepEqual(calls, [{ session: turn.session, messages: [] }])
  assert.deepEqual(turn.history, fresh().history)
})

test('Refuse disabled, busy, expired, malformed or mixed speech starts without contacting Hub', async () => {
  let calls = 0
  const check = (turn, input) => loadRoom(turn, input, new AbortController().signal, 'beta-max', () => calls++)
  for (const turn of [undefined, { allowSpeechStart: false }, { busy: true }, { expires: 0 }]) {
    await assert.rejects(check(turn && { ...fresh(), ...turn }, onset), /Invalid room start/)
  }
  for (const extra of [{ pcm: 'no' }, { text: '' }, { speechStart: false }, { prepare: true }]) {
    await assert.rejects(check(fresh(), { ...onset, ...extra }), /Invalid room start/)
  }
  assert.equal(calls, 0)
})

test('An aborted, misrouted, missing, or generated load response cannot claim readiness', async () => {
  const ctrl = new AbortController()
  for (const rows of [
    [loaded],
    [{ meta: loadMeta }],
    [{ meta: { ...loadMeta, served: 'elsewhere' } }, loaded],
    [{ meta: loadMeta }, { ...loaded, message: { content: 'text' } }],
    [{ meta: loadMeta }, { ...loaded, done_reason: 'stop' }]
  ]) {
    assert.equal(await loadRoom(fresh(), onset, ctrl.signal, 'beta-max', () => rows), false)
  }
  ctrl.abort()
  let calls = 0
  assert.equal(await loadRoom(fresh(), onset, ctrl.signal, 'beta-max', () => calls++), false)
  assert.equal(calls, 0)
})
