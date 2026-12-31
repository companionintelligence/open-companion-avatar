import assert from 'node:assert/strict'
import { request } from 'node:http'
import { test } from 'node:test'
import { jpeg, listen, valid, wav } from './protocol.mjs'

const cast = [{ id: 'mara', name: 'Mara', voice: 'af_heart' }]
const portrait = Buffer.from('ffd8ffc00011080080008003012200021101031101ffd9', 'hex')

test('bound camera input and accept only the exact native commands', () => {
  const msg = { op: 'ask', text: 'What colour?', jpeg: portrait.toString('base64') }
  assert.equal(valid(msg, cast), true)
  assert.equal(valid({ ...msg, text: ' ' }, cast), false)
  assert.equal(valid({ ...msg, url: 'local' }, cast), false)
  assert.equal(valid({ op: 'speak', text: 'x'.repeat(321) }, cast), false)
  assert.equal(valid({ op: 'select', id: '../mara' }, cast), false)
  assert.equal(valid({ op: 'select', id: 'mara' }, cast), true)
  assert.equal(valid({ op: 'stop', jpeg: '' }, cast), false)
  const huge = Buffer.from(portrait)
  huge.writeUInt16BE(513, 9)
  for (const value of [
    null,
    huge.toString('base64'),
    msg.jpeg + 'xx',
    'data:image/jpeg;base64,' + msg.jpeg,
    'a'.repeat(500000)
  ])
    assert.equal(jpeg(value), undefined)
})

test('local chat is bounded text only and reset takes no arguments', () => {
  const chat = { op: 'chat', text: 'a'.repeat(320) }
  assert.equal(valid(chat, cast), true)
  assert.equal(valid({ op: 'reset' }, cast), true)
  assert.equal(valid({ op: 'chat' }, cast), false)
  assert.equal(valid({ ...chat, op: 'ask' }, cast), false)
  assert.equal(valid({ ...chat, op: 'reset' }, cast), false)
  for (const text of [null, false, 5, ['hello'], '', '  ', 'a\0b', 'a'.repeat(321)])
    assert.equal(valid({ ...chat, text }, cast), false)
  for (const extra of [{ jpeg: portrait.toString('base64') }, { history: [] }, { id: 'mara' }, { url: 'local' }]) {
    assert.equal(valid({ ...chat, ...extra }, cast), false)
    assert.equal(valid({ op: 'reset', ...extra }, cast), false)
  }
})

test('emit mono little-endian PCM and bound the clip duration', () => {
  for (const b of [null, Buffer.alloc(0), Buffer.alloc(5), Buffer.alloc(48000 * 60 + 2)]) assert.throws(() => wav(b))
  const pcm = Buffer.from([0, 1, 0, 2])
  const encoded = wav(pcm)
  assert.equal(encoded.toString('ascii', 0, 4), 'RIFF')
  assert.deepEqual(
    [encoded.readUInt16LE(22), encoded.readUInt32LE(24), encoded.readUInt16LE(34), encoded.readUInt32LE(40)],
    [1, 24000, 16, 4]
  )
  assert.deepEqual(encoded.subarray(44), pcm)
})

test('private session rejects cross-origin control and remains read-only during capture', async (t) => {
  const commands = []
  const studio = {
    cast,
    readonly: true,
    state: () => ({ phase: 'idle' }),
    sound: (n) => (n === 2 ? wav(Buffer.alloc(2)) : undefined),
    frame: () => ({ bytes: portrait, sequence: 5, at: 100 }),
    accept(cmd) {
      commands.push(cmd)
      return ['chat', 'reset', 'stop'].includes(cmd.op)
    }
  }
  const server = await listen(0, studio)
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const { port, address } = server.address()
  assert.equal(address, '127.0.0.1')
  function call(path, data, headers = {}) {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: address,
          port,
          path: '/v1/' + path,
          method: data ? 'POST' : 'GET',
          headers: { 'Content-Type': 'application/json', ...headers }
        },
        async (res) => {
          const parts = []
          for await (const p of res) parts.push(p)
          resolve({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(parts) })
        }
      )
      req.on('error', reject)
      req.end(data ? JSON.stringify(data) : undefined)
    })
  }
  for (const headers of [
    { Origin: 'null' },
    { Host: 'localhost:' + port },
    { 'Sec-Fetch-Mode': 'cors' },
    { Cookie: 'c=v' },
    { Referer: 'https://example.org' }
  ]) {
    assert.equal((await call('state', null, headers)).status, 403)
  }
  assert.deepEqual(JSON.parse((await call('characters')).bytes).characters, cast)
  assert.equal((await call('frame.jpg?after=5')).status, 204)
  const f = await call('frame.jpg?after=2')
  assert.equal(f.headers['cache-control'], 'no-store')
  assert.equal(f.headers['x-sequence'], '5')
  assert.deepEqual(f.bytes, portrait)
  assert.equal((await call('audio/1.wav')).status, 404)
  assert.equal((await call('audio/2.wav')).headers['content-type'], 'audio/wav')
  const stop = { op: 'stop' }
  const chat = { op: 'chat', text: 'Tell me about tape drives' }
  const reset = { op: 'reset' }
  for (const cmd of [stop, chat, reset]) assert.equal((await call('command', cmd)).status, 403)
  studio.readonly = false
  assert.equal((await call('command', stop, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await call('command', { op: 'stop', extra: 1 })).status, 400)
  for (const cmd of [chat, reset]) {
    assert.equal((await call('command', cmd, { Origin: 'null' })).status, 403)
    assert.equal((await call('command', { ...cmd, jpeg: portrait.toString('base64') })).status, 400)
  }
  assert.deepEqual(commands, [])
  for (const cmd of [chat, reset]) {
    const res = await call('command', cmd)
    assert.equal(res.status, 202)
    assert.deepEqual(JSON.parse(res.bytes), { accepted: true })
  }
  assert.deepEqual(commands, [chat, reset])
  assert.equal((await call('command', { op: 'speak', text: 'test' })).status, 409)
  assert.equal((await call('command', stop)).status, 202)
  assert.equal((await call('command', { text: 'x'.repeat(490000) })).status, 413)
})
