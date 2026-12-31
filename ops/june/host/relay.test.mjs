import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { randomBytes, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chmodSync, mkdtempSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { setImmediate as tick } from 'node:timers/promises'
import { Readable } from 'node:stream'
import { connect, dispatcher, validate, readSecret } from './relay.mjs'
import { localHost, placement } from './host.mjs'

const id = randomUUID()
const system = { role: 'system', content: 'Answer briefly.' }
const user = { role: 'user', content: 'Explain magnetic tape.' }
const chat = { id, op: 'chat', messages: [system, user] }
const signal = new AbortController().signal
const model = 'qwen4:35b-a3b'
const m = {
  name: model,
  context_length: 4096,
  digest: '26a6ecb4f76f4cd753660a0f4d54556ae3d123e7305c86cab58f8eceaab1a3f1',
  size: 123,
  size_vram: 123,
  expires_at: '2319-01-01T00:00:00Z',
}
const stream = (rows) => Readable.from(rows.map((r) => Buffer.from(JSON.stringify(r) + '\n')))
const chunk = { model, message: { role: 'assistant', content: 'Answer.' }, done: false }
const finish = { model, message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop' }
test('requires explicit bounded inputs and rejects arbitrary settings', () => {
  validate(chat)
  validate({ op: 'tts', id, text: 'Ready.' })
  validate({ op: 'health', id })
  validate({ op: 'cancel', id })
  for (const row of [
    null,
    {},
    { ...chat, model: 'other' },
    { ...chat, url: 'elsewhere' },
    { ...chat, id: 'bad' },
    { ...chat, op: 'constructor' },
    { ...chat, messages: [user] },
    { ...chat, messages: [system, system, user] },
    { ...chat, messages: [system, { ...user, content: ' ' }] },
    { ...chat, messages: [system, { ...user, content: 'x'.repeat(7600) }] },
    { ...chat, messages: [system, ...Array(12).fill(user)] },
    { ...chat, messages: [system, { ...user, name: 'other' }] },
    { id, op: 'tts', text: 'x'.repeat(321) },
    { id, op: 'tts', text: 'ok', voice: 'other' },
    { id, op: 'cancel', target: 'any' },
  ])
    assert.throws(() => validate(row))
})
const noOwner = process.platform === 'win32' && 'Windows has neither user ids nor owner-only file modes'
test('only accepts an owner-only regular secret file in a private directory', { skip: noOwner }, () => {
  const tmp = mkdtempSync(join(tmpdir(), 'relay-'))
  try {
    const path = join(tmp, 'secret')
    const s = randomBytes(32).toString('base64url')
    writeFileSync(path, s + '\n', { mode: 0o600 })
    assert.equal(readSecret(path), s)
    symlinkSync(path, path + '.alias')
    assert.throws(() => readSecret(path + '.alias'))
    chmodSync(path, 0o640)
    assert.throws(() => readSecret(path))
    chmodSync(path, 0o600)
    writeFileSync(path, s + '\r\nX-Header: x')
    assert.throws(() => readSecret(path))
    writeFileSync(path, s)
    chmodSync(tmp, 0o755)
    assert.throws(() => readSecret(path))
  } finally {
    rmSync(tmp, { recursive: true })
  }
})
test('rejects model drift, offload, duplicate runners and wrong residency', () => {
  placement({ models: [m] })
  for (const change of [
    { name: 'other' },
    { context_length: 2048 },
    { digest: 'wrong' },
    { size_vram: 122 },
    { expires_at: '2020-01-01' },
  ])
    assert.throws(() => placement({ models: [{ ...m, ...change }] }))
  assert.throws(() => placement({ models: [m, m] }))
})
test('checks placement before and after chat, preserving split UTF-8 and the terminal event', async () => {
  const bytes = Buffer.from(
    [JSON.stringify({ ...chunk, message: { content: 'Café' } }), JSON.stringify(finish)].join('\n')
  )
  const edge = bytes.indexOf(195) + 1
  const calls = []
  const host = localHost(async (_, messages) => {
    calls.push(messages)
    return messages
      ? Readable.from([bytes.subarray(0, edge), bytes.subarray(edge)])
      : stream([{ models: [m] }])
  })
  const rows = []
  assert.deepEqual(await host.chat(signal, chat, (r) => rows.push(r)), { type: 'done' })
  assert.deepEqual(rows, [{ type: 'chunk', content: 'Café' }])
  assert.deepEqual(calls, [undefined, chat.messages, undefined])
})
test('refuses missing or truncated completions and private reasoning', async () => {
  for (const rows of [
    [chunk],
    [chunk, { ...finish, done_reason: 'length' }],
    [{ ...chunk, model: 'wrong' }, finish],
    [{ ...chunk, message: { thinking: 'private' } }, finish],
    [finish],
    [chunk, finish, chunk],
  ]) {
    const host = localHost(async (_, messages) => (messages ? stream(rows) : stream([{ models: [m] }])))
    await assert.rejects(host.chat(signal, chat, () => {}))
  }
})
test('health checks both services and the selected voice yields timed mono WAV', async () => {
  const host = localHost(
    async () => stream([{ models: [m] }]),
    () => ({
      ready: Promise.resolve(),
      call: async (input) => {
        assert.deepEqual(input, { voice: 'bf_emma', text: 'Hello.' })
        return {
          rate: 24000,
          pcm: Buffer.alloc(9600, 22).toString('base64'),
          ipa: [
            [0, 'p', 0.1],
            [0.1, 'a', 0.1],
          ],
        }
      },
    })
  )
  assert.deepEqual(await host.health(signal), { type: 'health', ready: true })
  const result = await host.tts(signal, { text: 'Hello.' })
  assert.equal(result.contentType, 'audio/wav')
  assert.equal(result.type, 'speech')
  const wav = Buffer.from(result.audioBase64, 'base64')
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  assert.equal(wav.readUInt32LE(24), 24000)
  assert(result.timings.visemes.length)
})
test('one chat, two TTS jobs, no duplicate submission, no leak after cancel or disconnect', async () => {
  const responses = [],
    signals = []
  const mock = async (signal) => {
    signals.push(signal)
    return new Promise((resolve, reject) =>
      signal.addEventListener('abort', () => reject(Error('sensitive details')))
    )
  }
  const handle = dispatcher({ tts: mock, chat: mock }, (r) => responses.push(r))
  for (const row of [
    chat,
    chat,
    { ...chat, id: randomUUID() },
    ...Array.from({ length: 3 }, () => ({ op: 'tts', id: randomUUID(), text: 'Hi' })),
  ])
    handle.receive(JSON.stringify(row))
  await tick()
  assert.equal(signals.length, 3)
  assert.deepEqual(
    responses.map((r) => r.status),
    [429, 429]
  )
  handle.receive(JSON.stringify({ id, op: 'cancel' }))
  assert(signals[0].aborted)
  handle.close()
  await tick()
  assert(signals.every((s) => s.aborted))
  assert.equal(responses.length, 2)
})
test('protocol errors expose no prompts or backend exception text', async () => {
  const received = []
  const handle = dispatcher(
    {
      chat: () => {
        throw Error('private')
      },
    },
    (v) => received.push(v)
  )
  handle.receive('not json')
  handle.receive('x'.repeat(49000))
  handle.receive(JSON.stringify({ id, op: 'bad' }))
  handle.receive(JSON.stringify(chat))
  await tick()
  assert.deepEqual(received, [
    { id, type: 'error', status: 502 },
    { id, type: 'error', status: 503 },
  ])
  handle.close()
})
test('fixed TLS endpoint, no redirects, no visitor logs, immediate disconnect on binary data', async () => {
  let ws
  const notes = []
  const token = randomBytes(32).toString('base64url')
  class Transport extends EventEmitter {
    constructor(url, opts) {
      super()
      assert.equal(url, 'wss://opencompanion.org/api/june/host')
      assert.equal(opts.headers.Authorization, 'Bearer ' + token)
      assert.equal(opts.rejectUnauthorized, true)
      assert.equal(opts.followRedirects, false)
      ws = this
    }
    terminate() {
      this.emit('close')
    }
  }
  const end = connect(Transport, token, {}, signal, (r) => notes.push(r))
  ws.emit('open')
  ws.emit('message', Buffer.alloc(10), true)
  assert.equal(await end, false)
  assert.deepEqual(notes, ['connected', 'disconnected'])
})
