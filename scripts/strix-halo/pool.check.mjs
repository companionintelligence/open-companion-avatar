import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chmodSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { model } from '../live-stories/turn.mjs'
import { poolModel } from './pool.mjs'

const served = hostname().split('.')[0]
const meta = {
  served,
  reported: model,
  requested: model + '@ctx-1m',
  backend: 'ollama',
  status: 200,
  id: 'request-1'
}
const stats = {
  served,
  mode: 'pool',
  model,
  requested: model + '@ctx-1m',
  status: 200,
  backend: 'ollama',
  request_id: meta.id,
  done: true,
  reason: 'stop'
}
const word = { model, message: { content: 'The console is here.' } }
const end = { model, done: true, done_reason: 'stop', stats }

async function studio(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hub-'))
  const socketPath = join(dir, 'q.sock')
  const replies = [],
    calls = [],
    receipts = []
  const llm = poolModel({ socketPath, report: (row) => receipts.push(row) })
  const server = createServer(async (req, res) => {
    assert.equal(req.headers.host, '127.0.0.1:54505')
    assert.equal(req.headers.authorization, undefined)
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: model }] }))
    assert.equal(req.url, '/v1/chat/completions')
    let data = ''
    for await (const chunk of req) data += chunk
    calls.push(JSON.parse(data))
    const reply = replies.shift()
    if (!reply) return res.writeHead(503).end()
    res.end(reply.map((row) => JSON.stringify(row)).join('\n'))
  })
  server.listen(socketPath)
  await once(server, 'listening')
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    rmSync(dir, { recursive: true, force: true })
  })
  chmodSync(socketPath, 0o600)
  return {
    calls,
    replies,
    receipts,
    socketPath,
    llm,
    ask(reply, signal = AbortSignal.timeout(3000)) {
      replies.push(reply)
      return Array.fromAsync(llm.answer([{ role: 'user', content: 'Where?' }], signal))
    }
  }
}

const unix = { skip: process.platform === 'win32' }
test('catalog access is distinct from verified local pool placement', unix, async (t) => {
  const s = await studio(t)
  assert.equal((await s.llm.resident(AbortSignal.timeout(3000))).expectedNode, served)
  assert.deepEqual(s.receipts, [])
  assert.deepEqual(await s.ask([{ meta }, word, end]), ['The console is here.'])
  assert.deepEqual(s.receipts, [{ served, model, via: 'pool', requestId: meta.id }])
  assert.equal(s.calls[0].incremental, true)
  assert.equal(s.calls[0].model, model)
})

test('no retries, fallback, or receipt when the broker fails or placement changes', unix, async (t) => {
  const s = await studio(t)
  const bad = [
    null,
    [word, end],
    [{ meta: { ...meta, id: {} } }, word, end],
    [{ meta: { ...meta, requested: 'other@ctx-1m' } }, word, end],
    [{ meta: { ...meta, requested: model + '@ctx-foreign' } }, word, end],
    [{ meta }, word],
    [{ meta }, word, { ...end, done_reason: 'length' }],
    [{ meta }, word, { ...end, stats: { ...stats, request_id: 'wrong' } }],
    [{ meta: { ...meta, served: 'another-host' } }, word, end],
    [{ meta }, word, { ...end, stats: { ...stats, mode: 'dedicated' } }],
    [{ meta }, { ...word, model: 'other' }, end],
    [{ meta }, { meta }, word, end],
    [{ meta }, { ...word, error: 'failed' }, end],
    [{ meta }, word, end, end]
  ]
  for (const reply of bad) await assert.rejects(s.ask(reply))
  assert.equal(s.calls.length, bad.length)
  assert.deepEqual(s.receipts, [])
})

test('a cancelled turn or group-readable socket never forwards a prompt', unix, async (t) => {
  const s = await studio(t)
  await assert.rejects(s.ask(null, AbortSignal.abort()))
  chmodSync(s.socketPath, 0o660)
  await assert.rejects(s.ask(null), /private Hub/)
  assert.equal(s.calls.length, 0)
})

test('optional Hub warmup waits for verified content and fails on a missing receipt', unix, async (t) => {
  const s = await studio(t)
  const signal = AbortSignal.timeout(3000)
  s.replies.push([{ meta }, word, end], [{ meta }, word], [{ meta }, end])
  await s.llm.warmup('June', signal)
  assert.deepEqual(s.calls[0].messages, [
    { role: 'system', content: 'June' },
    { role: 'user', content: 'Say only the word Ready.' }
  ])
  assert.equal(s.receipts[0].requestId, meta.id)
  assert.ok(s.receipts[1].hubReadyMs >= 0)
  await assert.rejects(s.llm.warmup('June', signal), /Missing Hub receipt/)
  await assert.rejects(s.llm.warmup('June', signal), /Empty Hub/)
  assert.equal(s.receipts.filter(row => 'hubReadyMs' in row).length, 1)
})
