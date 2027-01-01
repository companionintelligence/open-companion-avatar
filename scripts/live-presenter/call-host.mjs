import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { rendererStandby } from './call-standby.mjs'
import { privateRenderer } from './call-renderer.mjs'
import { loadCallVoice, loadCallMotion } from './call-voice.mjs'
import { loadCallAsr } from './call-asr.mjs'
import { loadClones } from './call-clones.mjs'
import { guestPool } from './call-rig.mjs'
import { guestVoice } from './call-guest.mjs'
import { returnPool } from './call-return.mjs'
import { openingCamera } from './call-opening.mjs'
import { loadFlash } from './call-flash.mjs'
import { guestCast } from './call-profiles.mjs'
import { serveCall, warm } from './call-session.mjs'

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
  castStandby = false,
  guestRig = false,
  standbyDepth = 1,
  flash,
  clones,
  cast = [],
  photos = false,
  body = false,
  standby = Boolean(motion) || castStandby,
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
    const features = {
      flash: flash?.available() ? ['mara'] : [],
      photos,
      body,
      voices: !!synthesize,
      cast,
      clones: clones?.names,
    }
    if (req.url === '/call?features=1') {
      res
        .writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        })
        .end(JSON.stringify(features))
      return
    }
    const manifest = JSON.stringify(features).replaceAll('<', '\\u003c')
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
          "script-src 'self'; style-src 'self'; img-src 'self' blob: data:; font-src 'self' data:; worker-src 'self'; connect-src " +
          websocket +
          "/session 'self'",
      })
      .end(
        content.replace(
          '</head>',
          () => '<script id="call-features" type="application/json">' + manifest + '</script></head>'
        )
      )
  })
  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: 640000,
  })
  const renderer = (fail) => privateRenderer(assets, fail, synthesize, motion, recognize)
  const preload = [...(standby ? ['mara'] : []), ...(castStandby ? ['jane', 'jack', 'john', 'sasha'] : [])]
  const pool =
    preload.length > 0 &&
    rendererStandby(renderer, () => server.listening, preload, {
      depth: castStandby ? standbyDepth : 1,
      body: castStandby && body,
      photos: castStandby && photos,
    })
  const rigs = guestRig && photos && guestPool(assets, () => server.listening)
  if (rigs) server.once('listening', rigs.warm)
  const visits = returnPool(pool ? pool.create : renderer)
  if (pool) server.once('listening', pool.warm)
  if (castStandby) {
    // Keep only the host's validated GGUF tag ready between calls. A missed
    // refresh must never block the service or substitute a different model.
    const lifetime = new AbortController()
    function refresh() {
      if (wss.clients.size) return
      const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(45000)])
      void warm(model, signal, true).catch(() => {
        if (!lifetime.signal.aborted) console.warn('Could not preheat the local call model.')
      })
    }
    server.once('listening', () => {
      refresh()
      const timer = setInterval(refresh, 4 * 60000).unref()
      server.once('close', () => {
        clearInterval(timer)
        lifetime.abort()
      })
    })
  }
  server.on('upgrade', (req, socket, head) => {
    if (!allowed(req, true) || req.url !== '/session') return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on('error', () => ws.terminate())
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
      const fail = () => ws.terminate()
      const createRenderer = async (actor, send, signal, profile = {}, visit) => {
        const lease = profile.flash ? flash?.take() : undefined
        if (lease) signal.addEventListener('abort', () => lease.close(), { once: true })
        const deliver = lease ? (jpeg, id, sample) => lease.deliver(send, jpeg, id, sample) : send
        const camera = actor === 'mara' && synthesize && !profile.clone ? openingCamera(deliver) : undefined
        // Idle motion does not depend on a voice engine. A cloned voice
        // gets no speculative speech, but can drive the rig with confirmed PCM.
        const photo = visit && profile.photo
        const guest = photo && recognize && (profile.clone || synthesize)
        const track = photo && rigs ? rigs.start(profile, send, signal) : undefined
        const capture = camera?.frame ?? deliver
        const { ready: pending, park } = visits.checkout(
          visit,
          fail,
          actor,
          track
            ? (...args) => {
                if (track.pocket()) capture(...args)
              }
            : capture,
          signal,
          profile
        )
        const view = guest ? guestVoice(pending, recognize, signal, fail, park, track) : await pending
        const prepare = profile.clone
          ? (text, turn) => clones.speak(profile.clone, text, turn)
          : synthesize && ((text, turn) => synthesize(profile.voice ?? actor, text, turn, profile.style))
        if (!prepare) return view
        return {
          ...view,
          engine: profile.flash ? (lease ? 'flash' : 'pocket') : undefined,
          prepare: profile.clone
            ? undefined
            : async (text, turn) => {
                const clip = await prepare(text, turn)
                turn.throwIfAborted()
                lease?.preview(clip, turn)
                if (!view.fitting) camera?.preview(view, text, clip, turn)
                return clip
              },
          async speak(text, audio, turn, position, prepared) {
            const clip = prepared ?? (await prepare(text, turn))
            turn.throwIfAborted()
            lease?.begin(position, clip.pcm, turn, prepared)
            if (prepared && camera && (await camera.confirm(clip, position.id, audio))) return
            turn.throwIfAborted()
            await view.speak(text, audio, turn, position, clip)
          },
        }
      }
      connect(ws, {
        createRenderer,
        clearVisit: visits.clear,
        model,
        capabilities: {
          photos,
          body,
          flash: flash ? ['mara'] : [],
          clones: clones?.names,
        },
      })
    })
  })
  server.on('close', () => {
    visits.close()
    if (rigs) rigs.close()
    if (pool) pool.close()
    flash?.close()
    clones?.close()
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
  const [synthesize, motion, recognize, clones] = await Promise.all([
    loadCallVoice(),
    loadCallMotion(),
    loadCallAsr(),
    loadClones(),
  ])
  const root = dirname(
    resolve(CALL_HTML || fileURLToPath(new URL('../../apps/web/dist/presenter.html', import.meta.url)))
  )
  const flash = synthesize && loadFlash(root)
  const photos = process.env.CALL_PHOTOS === '1'
  const castStandby = process.env.CALL_CAST_STANDBY === '1'
  callHost({
    origin: CALL_ORIGIN || assets,
    assets,
    html,
    synthesize,
    recognize,
    motion,
    castStandby,
    guestRig: castStandby && process.env.CALL_GUEST_RIG !== '0',
    standbyDepth: process.env.CALL_CAST_STANDBY_DEPTH === '2' ? 2 : 1,
    clones,
    flash,
    photos,
    cast: photos ? guestCast(root) : [],
    body: process.env.CALL_BODIES === '1',
    standby: (Boolean(motion) || castStandby) && process.env.CALL_MARA_STANDBY !== '0',
    model: CALL_MODEL || 'gemma4:e4b',
  }).listen(port, '127.0.0.1', () => console.log('Private call gateway listening on loopback', port))
}
