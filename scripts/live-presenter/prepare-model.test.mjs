import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createModelPreparation } from './prepare-model.mjs'
const model = 'test-model'
const requested = model + '@ctx-1m'
const setup = (postGenerate) => createModelPreparation({ model, requested, nodes: ['local'], postGenerate })
function receipt(headers = {}, fields = {}) {
  return Response.json({ model, done: true, done_reason: 'load', response: '', ...fields }, {
    headers: {
      'x-hub-pool-served-by': 'local', 'x-hub-pool-backend': 'ollama',
      'x-hub-pool-model': model, 'x-hub-pool-request-id': 'test', ...headers,
    },
  })
}
test('concurrent startup requests share one promptless model load', async () => {
  let calls = 0
  const prepare = setup(async (body, signal) => {
    calls++
    assert.deepEqual(body, { model: requested, stream: false })
    assert.equal(signal.aborted, false)
    return receipt()
  })
  assert.deepEqual(await Promise.all([prepare(), prepare()]), [true, true])
  assert.equal(calls, 1)
})
test('a chat completion, missing proof, or another host cannot pass as a load', async () => {
  for (const hdr of [{ 'served-by': 'peer' }, { model: 'other' }, { 'request-id': '' }, { backend: 'other' }]) {
    const headers = Object.fromEntries(Object.entries(hdr).map(([k,v]) => ['x-hub-pool-' + k,v]))
    assert.equal(await setup(() => receipt(headers))(), false)
  }
  for (const fields of [{ response: 'hello' }, { done: false }, { done_reason: 'stop' }, { model: 'other' }])
    assert.equal(await setup(() => receipt({}, fields))(), false)
})
test('transport failure neither blocks future starts nor retries automatically', async () => {
  let calls = 0
  const prepare = setup(() => {
    if (++calls === 1) throw Error('disconnected')
    return receipt()
  })
  assert.equal(await prepare(), false)
  assert.equal(calls, 1)
  assert.equal(await prepare(), true)
})

test('the background preparation deadline covers a cold worker load', async (t) => {
  const timeout = t.mock.method(AbortSignal, 'timeout')
  assert.equal(await setup(() => receipt())(), true)
  assert.deepEqual(timeout.mock.calls.map((call) => call.arguments[0]), [45_000])
})
