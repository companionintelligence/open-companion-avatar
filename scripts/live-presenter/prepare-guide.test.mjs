import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGuidePreparation } from './prepare-guide.mjs'
const opts = { model: 'guide', requested: 'guide@ctx-1m', nodes: ['local'], publicGuide: 'Studio guide.' }
function response(node = 'local', extra = {}) {
  return Response.json({
    model: 'guide', done: true, message: { content: 'discard' }, prompt_eval_count: 140,
    load_duration: 1_500_000, ...extra,
  }, { headers: { 'x-hub-pool-served-by': node, 'x-hub-pool-backend': 'ollama',
    'x-hub-pool-model': 'guide', 'x-hub-pool-request-id': 'test' } })
}
test('one public prefill per concurrent start, no user history or generated text in the result', async () => {
  let count = 0
  const prepare = createGuidePreparation({ ...opts, postChat(body, signal) {
    count++
    assert.deepEqual(body, { model: opts.requested, stream: false, think: false,
      messages: [{role:'system',content:opts.publicGuide}], options: {num_predict:1,temperature:0} })
    assert.ok(signal instanceof AbortSignal)
    return response()
  } })
  const a = prepare({messages:[{role:'user', content:'never'}]})
  assert.equal(a, prepare())
  assert.deepEqual(await a, { publicTokens: 140, load: 2 })
  assert.equal(count, 1)
})
test('reject a conversation as a guide, wrong host, failed transport and invalid timings', async () => {
  assert.throws(() => createGuidePreparation({...opts, postChat: response, publicGuide: [{role:'user'}]}))
  const calls = [() => response('other'), () => response('local',{done:false}),
    () => response('local',{load_duration:-1}), () => { throw Error() }, () => response()]
  const prepare = createGuidePreparation({...opts, postChat: () => calls.shift()()})
  for(let i = 0; i < 4; i++) assert.equal(await prepare(), null)
  assert.deepEqual(await prepare(), {publicTokens:140,load:2})
})

test('the background preparation deadline covers a cold worker load', async (t) => {
  const timeout = t.mock.method(AbortSignal, 'timeout')
  assert.ok(await createGuidePreparation({ ...opts, postChat: () => response() })())
  assert.deepEqual(timeout.mock.calls.map((call) => call.arguments[0]), [45_000])
})
