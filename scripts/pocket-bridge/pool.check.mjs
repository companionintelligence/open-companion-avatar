import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { WebSocketServer } from 'ws'
import { connectPool } from './pool.mjs'
import { wav } from './protocol.mjs'
import { unpack } from './speech.mjs'

test('extract native PCM even with a padded CoreAudio header', () => {
  const pcm = Buffer.from([1, 2, 3, 4])
  const bytes = wav(pcm)
  const filler = Buffer.from('464c4c520300000000000000', 'hex')
  assert.deepEqual(unpack(Buffer.concat([bytes.subarray(0, 36), filler, bytes.subarray(36)])), pcm)
  assert.throws(() => unpack(bytes.subarray(0, 45)))
  bytes.writeUInt32LE(16000, 24)
  assert.throws(() => unpack(bytes))
})

test('replay private turns through one pool socket, checking rate, order and renderer', async (t) => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await once(server, 'listening')
  t.after(() => server.close())
  let seq = 0,
    actor
  const input = Buffer.alloc(8000, 12)
  server.on('connection', (socket) => {
    let id = 0
    function send(event, extra) {
      socket.send(JSON.stringify({ event, id, ...extra }))
    }
    socket.on('message', (b, binary) => {
      if (!binary) {
        const msg = JSON.parse(b)
        if (msg.op === 'boot') {
          actor = msg.name
          send('intro', { via: actor === 'leo' ? 'dedicated' : 'pool' })
        }
        id++
        send('ready', { renderer: 'rig' })
      } else {
        assert.deepEqual(b, input)
        send('heard')
        send('speech', { pcm: 'AQA=', text: 'Yes', seq, offset: 0, rate: 24000 })
        send('end')
        send('spoken')
      }
    })
  })
  const { port } = server.address()
  await assert.rejects(connectPool(port, 'leo'), /Expected Hub pool/)
  await assert.rejects(connectPool(port, 'unknown'))
  const pool = await connectPool(port, 'mara')
  t.after(pool.close)
  const lines = []
  const play = (b, line) => lines.push([b.readInt16LE(), line])
  await assert.rejects(pool.turn(Buffer.alloc(1), play))
  await pool.turn(input, play)
  await pool.turn(input, play)
  assert.deepEqual(lines, [
    [1, 'Yes'],
    [1, 'Yes']
  ])
  seq = 3
  await assert.rejects(pool.turn(input, play), /Invalid phrase/)
})
