#!/usr/bin/env node
/** Loopback companion for a private simulation. No client ever receives pool credentials. */
import { randomUUID } from 'node:crypto'
import { museumSpeech } from './speechPool.mjs'
import { preparePool } from './preparePool.mjs'
import { createReadStream, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dedicated } from './dedicated.mjs'
import { webGuide } from './webGuide.mjs'
import { voiceGuide } from './liveVoice.mjs'
import { guideModel, makeGuide, spoken, inference } from './guide.mjs'

const port = Number(process.env.AVATAR_MUSEUM_PORT || 53967)
const host = '127.0.0.1:' + port
const origin = 'http://' + host
const dist = fileURLToPath(new URL('../../apps/web/dist', import.meta.url))
const { rooms } = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const turn = makeGuide(rooms)
const voice = 'bf_emma'
const localSlot = process.env.AVATAR_MUSEUM_DEDICATED_SOCKET
const warmPool = process.env.AVATAR_MUSEUM_WARM_POOL === '1'
const startRoom = process.env.AVATAR_MUSEUM_START_ROOM
if (startRoom !== undefined && !warmPool) throw Error('Start room requires pool preparation')
if (warmPool && (localSlot || process.env.AVATAR_MUSEUM_RELAY === '1'))
  throw Error('Pool preparation requires the direct HTTPS Hub configuration')

const tts = museumSpeech()
async function speak(text, signal) {
  if (typeof text !== 'string' || !text.trim() || text.length > 320) throw RangeError('Unsupported utterance')
  return spoken(await tts.call({ voice, text }, signal))
}

// Only an explicitly configured Hub receives the one synthetic preparation
// request. No visitor can connect until both readiness checks complete.
await Promise.all([
  tts.ready,
  warmPool && preparePool({ signal: AbortSignal.timeout(15_000), rooms, startRoom })
])
const streamVoice = voiceGuide(rooms, { speak, ask: localSlot ? dedicated(localSlot) : undefined })
// The legacy relay returns a whole message only. Keep its existing path.
const streamWeb = process.env.AVATAR_MUSEUM_RELAY !== '1' && webGuide(rooms)

const types = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json'
}
function givenRoom(ref) {
  if (!ref) return
  const link = new URL(ref)
  if (link.origin !== origin) return
  const env = link.searchParams.get('env')
  return (
    rooms.find((r) => [r.id, r.id.slice(7)].includes(env))?.id || (env === 'museum' ? rooms[0].id : undefined)
  )
}

const server = createServer(async (req, res) => {
  const finish = (status, body) => {
    if (!res.destroyed && !res.headersSent) {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
  }
  const controller = new AbortController()
  res.on('close', () => controller.abort())
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(35000)])
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'same-origin')
  try {
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== origin) ||
      req.headers.forwarded ||
      req.headers['x-forwarded-for']
    )
      return finish(403, {})
    const path = new URL(req.url, origin).pathname
    if (req.method === 'GET') {
      if (path === '/config.json') {
        const room = givenRoom(req.headers.referer)
        return finish(
          200,
          room
            ? {
                llm: { llm_provider: 'proxy', proxy_url: '/api/chat', proxy_model: guideModel },
                tts: { mode: 'headtts', voice, recordings: false }
              }
            : {}
        )
      }
      if (path === '/api/health') {
        if (req.headers['sec-fetch-site'] !== 'same-origin' || !givenRoom(req.headers.referer))
          return finish(403, {})
        await inference([{ role: 'user', content: 'Reply with just ready.' }], randomUUID(), signal)
        return finish(200, { reachable: true, status: 'ok' })
      }
      if (path === '/health') {
        await tts.health?.(signal)
        return finish(200, { speech: 'ready', expected: guideModel })
      }
      const file = resolve(dist, path === '/' ? 'index.html' : decodeURIComponent(path.slice(1)))
      if (!file.startsWith(dist + sep) || !statSync(file, { throwIfNoEntry: false })?.isFile())
        return finish(404, {})
      res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' })
      if (path === '/')
        return res.end(
          readFileSync(file, 'utf8').replace('</head>', '<meta name="avatar-live-museum"></head>')
        )
      return createReadStream(file)
        .on('error', () => res.destroy())
        .pipe(res)
    }
    if (req.method !== 'POST' || !/^application\/json(;|$)/i.test(req.headers['content-type'] || ''))
      return finish(400, {})
    const native = path === '/museum'
    if (
      native
        ? req.headers.origin || req.headers['sec-fetch-site'] || req.headers.referer
        : req.headers.origin !== origin
    )
      return finish(403, {})
    const chunks = []
    let length = 0
    for await (const buf of req) {
      if ((length += buf.length) > 65536) return finish(413, {})
      chunks.push(buf)
    }
    const input = JSON.parse(Buffer.concat(chunks))
    if (!input || typeof input !== 'object') return finish(400, {})
    if (path === '/api/tts/timed') return finish(200, await speak(input.text, signal))
    const room = native ? input.room : givenRoom(req.headers.referer)
    if (!native && (!room || path !== '/api/chat')) return finish(404, {})
    const last = input.messages?.at?.(-1)
    const question = native ? input.question : last?.role === 'user' ? last.content : null
    const session = native ? input.session : input.sessionId
    if (!native && streamWeb) {
      const reply = await streamWeb({ room, session, question }, (row, route) => {
        if (!res.headersSent) res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'X-Museum-Source': route.served,
          'X-Museum-Model': route.reported ?? '',
          'X-Museum-Connection': route.connection ?? (route.id ? 'hub' : 'safety')
        })
        res.write('data: ' + JSON.stringify(row) + '\n\n')
      }, signal)
      res.end()
      if (reply.live) {
        const { answer: _answer, ...audit } = reply
        console.log(JSON.stringify({ at: new Date(), room, native, ...audit }))
      }
      return
    }
    if (native && input.stream === true) {
      // Opt in at the native loopback endpoint. Keep whole WAV replies for
      // older clients. A missing terminal row always means interruption.
      const emit = (row) => {
        signal.throwIfAborted()
        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
        res.write(JSON.stringify(row) + '\n')
      }
      await streamVoice({ room, session, question }, emit, signal)
      return res.end()
    }
    const reply = await turn({ room, session, question }, signal)
    // The local safety message should reach the screen immediately, even with a busy speech worker.
    if (native && !reply.live && reply.served === 'local-safety') return finish(200, reply)
    if (!native) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'X-Museum-Source': reply.served,
        'X-Museum-Model': reply.model,
        'X-Museum-Connection': reply.connection || 'safety'
      })
      res.end(
        'data: ' + JSON.stringify({ type: 'chunk', content: reply.answer }) + '\n\ndata: {"type":"done"}\n\n'
      )
    } else {
      const start = Date.now()
      const wav = await speak(reply.answer, signal)
      reply.speechMs = Date.now() - start
      finish(200, { ...reply, ...wav })
    }
    if (!reply.live) return
    const { answer: _answer, ...audit } = reply
    console.log(JSON.stringify({ at: new Date(), room, native, ...audit }))
  } catch (e) {
    console.error('Turn unavailable', e.name)
    if (res.destroyed || res.writableEnded) return
    if (res.headersSent) {
      // The first clause already went out. Fail the browser turn explicitly.
      // The native NDJSON reader uses a missing terminal row for interruption.
      if (res.getHeader('Content-Type') === 'text/event-stream')
        return res.end('data: {"type":"error","message":"No verified tour reply"}\n\n')
      return res.end()
    }
    finish(e instanceof RangeError || e instanceof SyntaxError ? 400 : 503, {
      error: 'No verified tour reply'
    })
  }
})
server.listen(port, '127.0.0.1', () => console.log('Museum guide listening on ' + origin + '/?env=museum'))
