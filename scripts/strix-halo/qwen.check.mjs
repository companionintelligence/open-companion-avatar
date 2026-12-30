import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { model } from '../live-stories/turn.mjs'
import { localModel } from './qwen.mjs'

const gpu = { model, size: 200, size_vram: 200, context_length: 8192 }
const finish = {
  model,
  message: { content: '' },
  done: true,
  done_reason: 'stop'
}
const first = {
  model,
  message: { content: 'Listen to the tape.' },
  done: false
}

async function studio(t, profiles, reply = [first, finish]) {
  const calls = []
  const server = createServer(async (req, res) => {
    if (req.url === '/api/ps') return res.end(JSON.stringify({ models: [profiles.shift()] }))
    if (req.url !== '/api/chat' || req.method !== 'POST') return res.writeHead(404).end()
    let input = ''
    for await (const data of req) input += data
    calls.push(JSON.parse(input))
    res.end(reply.map((packet) => JSON.stringify(packet)).join('\n') + '\n')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const llm = localModel({ port: server.address().port })
  return {
    calls,
    prime: () => llm.prime('Test guide', AbortSignal.timeout(4000)),
    ask: () => Array.fromAsync(llm.answer([{ role: 'user', content: 'Hi' }], AbortSignal.timeout(4000)))
  }
}
test('reuses the resident GPU context and accepts one completed local reply', async (t) => {
  const { calls, ask } = await studio(t, [gpu, gpu])
  assert.deepEqual(await ask(), ['Listen to the tape.'])
  assert.equal(calls.length, 1)
  assert.equal(calls[0].model, model)
  assert.equal(calls[0].options.num_ctx, 8192)
  assert.equal(calls[0].think, false)
})
test('rejects partial or missing GPU residency and mismatched models before sending prompts', async (t) => {
  for (const bad of [{ size_vram: 199 }, { context_length: 512 }, { model: 'other' }, { size: null }]) {
    const { calls, ask } = await studio(t, [{ ...gpu, ...bad }])
    await assert.rejects(ask())
    assert.equal(calls.length, 0)
  }
})
test('cannot finish on a different context, truncated response or wrong worker output', async (t) => {
  const moved = await studio(t, [gpu, { ...gpu, context_length: 4096 }])
  await assert.rejects(moved.ask())
  for (const reply of [
    [first],
    [first, { ...finish, done_reason: 'length' }],
    [{ ...first, model: 'other' }, finish]
  ]) {
    const { ask } = await studio(t, [gpu, gpu], reply)
    await assert.rejects(ask())
  }
})

test('Sasha can speak an opening phrase as soon as the connector arrives in full', async (t) => {
  const stream = ['Agents draft briefs ', 'from', ' authorized sources.', ' Cite them.'].map((content) => ({
    model,
    message: { content },
    done: false
  }))
  const { ask } = await studio(t, [gpu, gpu], [...stream, finish])
  assert.deepEqual(await ask(), ['Agents draft briefs', 'from authorized sources.', 'Cite them.'])
})

test('a one-token system prefill is discarded and does not relax reply validation', async (t) => {
  const stop = { ...finish, done_reason: 'length' }
  const { calls, prime, ask } = await studio(t, [gpu, gpu, gpu], [first, stop])
  assert.equal(await prime(), undefined)
  assert.deepEqual(calls[0].messages, [{ role: 'system', content: 'Test guide' }])
  assert.equal(calls[0].options.num_predict, 1)
  await assert.rejects(ask(), /Incomplete/)
  assert.equal(calls[1].options.num_predict, 96)
})
