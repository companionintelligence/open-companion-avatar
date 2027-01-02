// Lends this machine's graphics chip to the neural window. It listens on loopback for named pages, or on
// a private Unix socket for the Avatar proxy, which checks pages itself (apps/proxy/src/routes/neural.ts).
//   GET /neural/status          hardware and installed portraits
//   WS  /neural/live?build=ID   speech in, pictures out. The page’s side is apps/web/src/neural/hosted.ts.
import { chmodSync, lstatSync, unlinkSync } from 'node:fs'
import { createServer } from 'node:http'
import { createConnection } from 'node:net'
import { isAbsolute } from 'node:path'
import { WebSocketServer } from 'ws'
import { DRIVERS, FPS, RATE, start } from './drivers.mjs'

const MAX_SECONDS = 30
const MAX_SPEECH = 2 * RATE * MAX_SECONDS
/** A worker takes seconds to load, so it outlives a closed window for a while. */
const KEEP_MS = 5 * 60_000
/** Past this much unsent video the page is too far behind to use it. */
const MAX_BACKLOG = 4_000_000

export function neuralHost({ config, hardware, launch = start, keepMs = KEEP_MS }) {
  const origins = new Set(config.origins)
  let port
  let loaded
  let client
  let measured

  /** A loaded model holds memory it needs, so free memory only means something while none is. */
  const look = async () => (loaded && measured) || (measured = await hardware())

  /** A page on another site can reach loopback too. Its Origin gives it away, and Host stops DNS tricks. */
  const allowed = ({ headersDistinct: { host, origin } }) =>
    typeof port === 'string' ||
    (host?.length === 1 &&
    (host[0] === '127.0.0.1:' + port || host[0] === 'localhost:' + port) &&
    origin?.length === 1 &&
    origins.has(origin[0]))

  const unload = async () => {
    const old = loaded
    loaded = undefined
    clearTimeout(old?.timer)
    await old?.worker.close()
  }

  const server = createServer((req, res) => {
    if (!allowed(req)) return res.writeHead(403).end()
    if (req.headers.origin) res.setHeader('Access-Control-Allow-Origin', req.headers.origin)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Cache-Control', 'no-store')
    if (req.method === 'OPTIONS') return res.setHeader('Access-Control-Allow-Private-Network', 'true').writeHead(204).end()
    if (req.method !== 'GET' || req.url !== '/neural/status') return res.writeHead(404).end()
    look().then(
      (found) => {
        const installed = Object.entries(config.builds).map(([id, { head }]) => ({ id, head }))
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ hardware: found, installed }))
      },
      () => res.writeHead(503).end()
    )
  })

  const sockets = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: MAX_SPEECH })
  server.on('upgrade', (req, socket, head) => {
    // An address such as // doesn't parse, and a throw here would stop the host.
    const url = URL.parse(req.url, 'http://localhost')
    const build = url?.searchParams.get('build')
    if (!allowed(req) || url?.pathname !== '/neural/live' || !Object.hasOwn(config.builds, build ?? ''))
      return socket.destroy()
    sockets.handleUpgrade(req, socket, head, (ws) => connect(ws, build))
  })

  /** In turn, so that two windows opened together can't start two models. */
  let loading = Promise.resolve()
  const load = (build) => (loading = loading.then(() => loadNext(build)))

  async function loadNext(build) {
    if (loaded?.build === build) {
      clearTimeout(loaded.timer)
      return loaded
    }
    // One model at a time. Two rarely fit, and the second would fail halfway through loading.
    await unload()
    await look().catch(() => {})
    const worker = launch(build, { ...config.builds[build], ssh: config.ssh })
    const entry = (loaded = { build, worker, ready: undefined, timer: undefined })
    worker.once('ready', (ready) => {
      entry.ready = ready
    })
    worker.once('exit', () => {
      if (loaded === entry) loaded = undefined
    })
    return entry
  }

  async function connect(ws, build) {
    const send = (header, payload) => {
      if (ws.readyState !== 1) return
      ws.send(JSON.stringify(payload ? { ...header, bytes: payload.length } : header))
      if (payload) ws.send(payload)
    }
    const fail = (code) => {
      send({ op: 'failed', code })
      ws.close()
    }
    ws.on('error', () => ws.terminate())
    if (client) return fail('busy')
    client = ws
    ws.once('close', () => {
      client = undefined
    })
    // A page has nothing to say before it has a portrait.
    const early = () => fail('protocol')
    ws.on('message', early)
    const entry = await load(build)
    const { worker } = entry
    ws.off('message', early)
    if (ws.readyState !== 1) return rest(entry)
    let speech
    let turn
    let openSamples = 0
    const appendable = typeof worker.append === 'function'

    const ready = ({ side, still }) => send({ op: 'ready', build, side, fps: FPS, appendable }, still)
    const frame = ({ id, index, jpeg }) => {
      if (id === turn && ws.bufferedAmount < MAX_BACKLOG) send({ op: 'frame', id, index }, jpeg)
    }
    const done = ({ id, frames }) => {
      if (id === turn) send({ op: 'done', id, frames })
    }
    const exit = () => fail('worker')
    if (entry.ready) ready(entry.ready)
    else worker.once('ready', ready)
    worker.on('frame', frame).on('done', done).once('exit', exit)

    ws.on('message', (data, binary) => {
      try {
        if (binary) {
          if (!speech || data.length !== 2 * speech.samples || !entry.ready) return fail('protocol')
          const { id, more, append, total } = speech
          speech = undefined
          turn = id
          openSamples = more ? total : 0
          return append ? worker.append(id, data, more) : worker.speak(id, data, more)
        }
        if (speech) return fail('protocol')
        const { op, id, samples, more = false } = JSON.parse(data.toString())
        if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) return fail('protocol')
        if (op === 'stop') {
          if (turn === id) {
            turn = undefined
            openSamples = 0
          }
          return worker.stop(id)
        }
        const append = op === 'append'
        // The original 30 second limit applies to the entire stream, not each packet.
        if ((op !== 'speech' && !append) || typeof more !== 'boolean' || (more && !appendable) ||
          (append && (!openSamples || turn !== id)) || !Number.isSafeInteger(samples) || samples < 1)
          return fail('protocol')
        const total = (append ? openSamples : 0) + samples
        if (2 * total > MAX_SPEECH) return fail('protocol')
        if (!append && turn) {
          worker.stop(turn)
          turn = undefined
        }
        speech = { id, samples, append, more, total }
      } catch {
        fail('protocol')
      }
    })
    ws.once('close', () => {
      if (turn) worker.stop(turn)
      worker.off('ready', ready).off('frame', frame).off('done', done).off('exit', exit)
      rest(entry)
    })
  }

  function rest(entry) {
    if (loaded === entry && !client) entry.timer = setTimeout(unload, keepMs).unref()
  }

  return {
    /** Takes a loopback port, or the absolute path of a Unix socket. */
    async listen(wanted) {
      const open = (...where) => new Promise((resolve, reject) => server.once('error', reject).listen(...where, resolve))
      if (typeof wanted === 'string') {
        await clear(wanted)
        // Whoever can open the socket can use the graphics chip, so it belongs to this user from the start.
        const mask = process.umask(0o177)
        try {
          await open(wanted)
        } finally {
          process.umask(mask)
        }
        chmodSync(wanted, 0o600)
        return (port = wanted)
      }
      await open(wanted, '127.0.0.1')
      return (port = server.address().port)
    },
    async close() {
      for (const ws of sockets.clients) ws.terminate()
      await Promise.all([loading.then(unload), new Promise((resolve) => server.close(resolve))])
    },
  }
}

/** Removes the socket a crashed host left behind, and nothing else. */
async function clear(path) {
  const found = lstatSync(path, { throwIfNoEntry: false })
  if (!found) return
  if (!found.isSocket()) throw Error(path + ' exists and isn’t a socket')
  const live = await new Promise((resolve) => {
    const probe = createConnection({ path }, () => resolve(true)).on('error', () => resolve(false))
    probe.on('connect', () => probe.destroy())
  })
  if (live) throw Error('Another neural host is using ' + path)
  unlinkSync(path)
}

const HEADS = new Set(['jane', 'jack', 'john', 'sasha'])

/** The config names commands to run, so mistakes in it must stop the host, not surprise somebody later. */
export function readConfig(text, destination) {
  const { origins = ['http://localhost:5173', 'http://127.0.0.1:5173'], ssh, socket, builds = {} } = JSON.parse(text)
  if (!Array.isArray(origins) || origins.some((origin) => !URL.canParse(origin) || new URL(origin).origin !== origin))
    throw Error('origins: list exact page origins, such as http://localhost:5173')
  if (ssh !== undefined && !destination.test(ssh)) throw Error('ssh: expected a destination such as user@host')
  if (socket !== undefined && (typeof socket !== 'string' || !isAbsolute(socket))) throw Error('socket: expected an absolute path')
  for (const [id, { command, head } = {}] of Object.entries(builds)) {
    if (!Object.hasOwn(DRIVERS, id)) throw Error('builds: no driver for ' + id)
    if (typeof command !== 'string' || !command.trim()) throw Error(id + ': add the command that starts its worker')
    if (!HEADS.has(head)) throw Error(id + ': head must be one of ' + [...HEADS].join(', '))
  }
  return { origins, ssh, socket, builds }
}
