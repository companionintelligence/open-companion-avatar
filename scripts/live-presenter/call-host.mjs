import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { maraStandby } from './call-standby.mjs'
import { privateRenderer } from './call-renderer.mjs'
import { loadCallVoice, loadCallMotion } from './call-voice.mjs'
import { loadCallAsr } from './call-asr.mjs'
import { serveCall } from './call-session.mjs'

// Only a fixed tailnet HTTPS origin or the local development origin. The
// reverse proxy must preserve Host and Origin. Never derive either from X-*.
export function callHost({
  origin,
  assets,
  html,
  model,
  synthesize,
  recognize,
  motion,
  standby = Boolean(motion),
  connect = serveCall,
}) {
  const url = new URL(origin)
  if (
    url.origin !== origin ||
    !(origin === assets || (url.protocol === 'https:' && url.hostname.endsWith('.ts.net')))
  )
    throw Error('Expected a private call origin')
  const local = new URL(assets)
  if (local.origin !== assets || local.hostname !== '127.0.0.1' || local.protocol !== 'http:')
    throw Error('Expected a loopback renderer')
  const content = html.replace('<head>', '<head><meta name="avatar-phone-call" content="enabled">')
  if (content === html) throw Error('Expected the presenter build')
  const websocket = origin.replace(/^http/, 'ws')
  const allowed = (req, upgrade) => {
    const h = req.headersDistinct
    return (
      req.method === 'GET' &&
      h.host?.length === 1 &&
      h.host[0] === url.host &&
      ((!upgrade && !h.origin) || (h.origin?.length === 1 && h.origin[0] === origin))
    )
  }
  const server = createServer((req, res) => {
    if (!allowed(req, false) || req.url.split('?')[0] !== '/call') {
      res.writeHead(403).end()
      return
    }
    res
      .writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        'Permissions-Policy': 'camera=(), microphone=(self)',
        'Content-Security-Policy':
          "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; " +
          "script-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self' data:; worker-src 'self'; connect-src " +
          websocket +
          '/session',
      })
      .end(content)
  })
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 640000 })
  const renderer = (fail) => privateRenderer(assets, fail, synthesize, motion, recognize)
  const pool =
    standby &&
    maraStandby(
      renderer,
      () => server.listening && !wss.clients.size,
      () => wss.clients.size < 2
    )
  if (pool) server.once('listening', pool.warm)
  server.on('upgrade', (req, socket, head) => {
    if (!allowed(req, true) || req.url !== '/session') return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on('error', () => ws.terminate())
      if (pool)
        ws.once('close', () => {
          if (!wss.clients.size) pool.schedule()
        })
      if (wss.clients.size > 2) {
        ws.send(JSON.stringify({ event: 'failure', code: 'busy' }))
        ws.close(1013)
        return
      }
      let alive = true
      const timer = setInterval(() => {
        if (!alive) return ws.terminate()
        alive = false
        ws.ping()
      }, 15000)
      ws.on('pong', () => {
        alive = true
      })
      ws.once('close', () => clearInterval(timer))
      const createRenderer = (pool ? pool.create : renderer)(() => ws.terminate())
      connect(ws, { createRenderer, model })
    })
  })
  server.on('close', () => {
    if (pool) pool.close()
    wss.close()
  })
  return server
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { CALL_ORIGIN, CALL_ASSETS, CALL_HTML, CALL_MODEL, CALL_PORT } = process.env
  const port = Number(CALL_PORT || 15858)
  const assets = CALL_ASSETS || 'http://127.0.0.1:15857'
  const html = readFileSync(
    CALL_HTML || new URL('../../apps/web/dist/presenter.html', import.meta.url),
    'utf8'
  )
  const [synthesize, motion, recognize] = await Promise.all([loadCallVoice(), loadCallMotion(), loadCallAsr()])
  callHost({
    origin: CALL_ORIGIN || assets,
    assets,
    html,
    synthesize,
    recognize,
    motion,
    standby: Boolean(motion) && process.env.CALL_MARA_STANDBY !== '0',
    model: CALL_MODEL || 'gemma4:e4b',
  }).listen(port, '127.0.0.1', () => console.log('Private call gateway listening on loopback', port))
}
