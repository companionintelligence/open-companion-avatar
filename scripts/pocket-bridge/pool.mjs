// An explicitly configured, SSH-forwarded Halo session, never a URL from
// a client. The worker verifies each model receipt before ending the turn.
import WebSocket from 'ws'
import { once } from 'node:events'

export async function connectPool(port, character) {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !['mara', 'leo'].includes(character))
    throw Error('Invalid Pocket pool settings')
  const ws = new WebSocket('ws://127.0.0.1:' + port + '/session', {
    origin: 'http://127.0.0.1:' + port,
    handshakeTimeout: 15000,
    perMessageDeflate: false,
    maxPayload: 4200000
  })
  let pending,
    closed = false,
    fresh = true,
    busy = false
  const queue = []
  function close() {
    if (closed) return
    closed = true
    pending?.reject(Error('Pool disconnected'))
    ws.terminate()
  }
  ws.on('close', close)
  ws.on('error', close)
  ws.on('message', (bytes) => {
    try {
      const row = JSON.parse(bytes.toString())
      if (pending) {
        pending.resolve(row)
        pending = undefined
      } else if (queue.length < 32) queue.push(row)
      else close()
    } catch {
      close()
    }
  })
  async function receive() {
    if (queue.length) return queue.shift()
    if (closed) throw Error('Pool disconnected')
    pending = Promise.withResolvers()
    const timer = setTimeout(close, 30000)
    try {
      return await pending.promise
    } finally {
      clearTimeout(timer)
    }
  }

  try {
    await once(ws, 'open')
    ws.send(JSON.stringify({ op: 'boot', name: character }))
    const intro = await receive()
    if (intro.event !== 'intro' || intro.via !== 'pool') throw Error('Expected Hub pool')
  } catch (error) {
    close()
    throw error
  }

  async function turn(input, play) {
    if (busy || closed) throw Error('Pool unavailable')
    if (!Buffer.isBuffer(input) || input.length % 2 || input.length < 8000 || input.length > 640000)
      throw Error('Expected 0.25–20 seconds of 16 kHz mono PCM16')
    busy = true
    try {
      if (!fresh) ws.send(JSON.stringify({ op: 'next' }))
      fresh = false
      const ready = await receive()
      if (ready.event !== 'ready' || !ready.id || ready.renderer !== 'rig') throw Error('Wrong presenter')
      let heard = false,
        index = 0,
        offset = 0,
        ended = false
      ws.send(input)
      for (;;) {
        const row = await receive()
        if (row.id !== ready.id) throw Error('Turn changed')
        if (!heard && row.event === 'heard') {
          heard = true
          continue
        }
        if (heard && !ended && row.event === 'speech') {
          const pcm = Buffer.from(row.pcm, 'base64')
          if (
            row.rate !== 24000 ||
            row.seq !== index++ ||
            row.offset !== offset ||
            !pcm.length ||
            pcm.length % 2 ||
            typeof row.text !== 'string' ||
            row.text.length > 320
          )
            throw Error('Invalid phrase')
          offset += pcm.length / 2
          await play(pcm, row.text)
        } else if (!ended && index > 0 && row.event === 'end') ended = true
        else if (ended && row.event === 'spoken') return
        else throw Error('Unexpected pool event')
      }
    } catch (error) {
      close()
      throw error
    } finally {
      busy = false
    }
  }
  return { turn, close }
}
