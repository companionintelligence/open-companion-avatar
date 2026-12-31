// Small, opt-in native surface. Never serve the browser renderer or assets on
// this origin. A browser must not be able to drive or inspect a native camera.
import { createServer } from 'node:http'
import { once } from 'node:events'

export function wav(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length % 2 || bytes.length > 48000 * 60)
    throw Error('Invalid mono PCM')
  const h = Buffer.alloc(44)
  h.write('RIFF')
  h.writeUInt32LE(bytes.length + 36, 4)
  h.write('WAVEfmt ', 8)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(1, 22)
  h.writeUInt32LE(24000, 24)
  h.writeUInt32LE(48000, 28)
  h.writeUInt16LE(2, 32)
  h.writeUInt16LE(16, 34)
  h.write('data', 36)
  h.writeUInt32LE(bytes.length, 40)
  return Buffer.concat([h, bytes])
}

export function jpeg(value) {
  if (typeof value !== 'string' || value.length > 478000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return
  const bytes = Buffer.from(value, 'base64')
  if (
    bytes.length > 350 * 1024 ||
    bytes.length < 20 ||
    bytes.toString('base64') !== value ||
    bytes.readUInt16BE() !== 0xffd8 ||
    bytes.readUInt16BE(bytes.length - 2) !== 0xffd9
  )
    return
  // Reject oversized frames before creating browser bitmaps.
  for (let pos = 2; pos + 9 < bytes.length; ) {
    if (bytes[pos++] !== 255) return
    const tag = bytes[pos++],
      n = bytes.readUInt16BE(pos)
    if (n < 2 || pos + n > bytes.length) return
    if (tag === 0xc0 || tag === 0xc2) {
      const w = bytes.readUInt16BE(pos + 5),
        h = bytes.readUInt16BE(pos + 3)
      if (n >= 11 && w > 0 && h > 0 && Math.max(w, h) <= 512) return bytes
      return
    }
    if (tag === 0xda) return
    pos += n
  }
}

export function valid(msg, cast) {
  if (!msg || Array.isArray(msg) || typeof msg !== 'object') return false
  const keys = Object.keys(msg).sort().join()
  const line =
    typeof msg.text === 'string' && msg.text.trim().length > 0 && msg.text.length <= 320 && !msg.text.includes('\0')
  switch (msg.op) {
    case 'select':
      return keys === 'id,op' && cast.some((p) => p.id === msg.id)
    case 'reset':
    case 'stop':
      return keys === 'op'
    case 'chat':
    case 'speak':
      return keys === 'op,text' && line
    case 'ask':
      return keys === 'jpeg,op,text' && line && !!jpeg(msg.jpeg)
    default:
      return false
  }
}

export async function listen(port, studio) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Bad port')
  const server = createServer({ requestTimeout: 5000, headersTimeout: 4000 }, async (req, res) => {
    function reply(code, body = '', type = 'application/json') {
      const bytes = typeof body === 'object' && !Buffer.isBuffer(body) ? JSON.stringify(body) : body
      res.writeHead(code, {
        'Content-Type': type,
        'Content-Length': Buffer.byteLength(bytes),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin'
      })
      res.end(bytes)
    }
    try {
      if (
        req.headers.host !== '127.0.0.1:' + server.address().port ||
        req.headers.origin !== undefined ||
        req.headersDistinct.host?.length !== 1 ||
        req.headers['sec-fetch-site'] ||
        req.headers['sec-fetch-mode'] ||
        req.headers.cookie ||
        req.headers.referer
      )
        return reply(403)
      if (req.method === 'GET') {
        if (req.url === '/v1/characters') return reply(200, { characters: studio.cast })
        if (req.url === '/v1/state') return reply(200, studio.state())
        const audio = req.url.match(/^\/v1\/audio\/([1-9][0-9]{0,10})\.wav$/)
        if (audio) {
          const bytes = studio.sound(Number(audio[1]))
          return bytes ? reply(200, bytes, 'audio/wav') : reply(404)
        }
        const frame = req.url.match(/^\/v1\/frame\.jpg(?:\?after=(\d{1,16}))?$/)
        if (frame) {
          const { sequence, bytes, at } = studio.frame()
          res.setHeader('X-Sequence', String(sequence))
          if (!bytes || Number(frame[1] || 0) === sequence) return reply(204)
          res.setHeader('X-Frame-Ms', String(Math.round(at)))
          return reply(200, bytes, 'image/jpeg')
        }
      }
      if (req.method !== 'POST' || req.url !== '/v1/command') return reply(404)
      if (!/^application\/json(?:;.*)?$/i.test(req.headers['content-type'] || '')) return reply(415)
      if (studio.readonly) return reply(403)
      const parts = []
      let n = 0
      for await (const part of req) {
        n += part.length
        if (n > 485000) return reply(413)
        parts.push(part)
      }
      const cmd = JSON.parse(Buffer.concat(parts).toString('utf8'))
      if (!valid(cmd, studio.cast)) return reply(400)
      if (!studio.accept(cmd)) return reply(409)
      reply(202, { accepted: true })
    } catch {
      if (!res.headersSent) reply(400)
    }
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  return server
}
