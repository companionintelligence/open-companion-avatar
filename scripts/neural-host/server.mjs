// Lends this machine's graphics chip to the neural window. Loopback only, and only for named pages.
//   GET /neural/status          hardware and installed portraits
//   WS  /neural/live?build=ID   speech in, pictures out. The page’s side is apps/web/src/neural/hosted.ts.
import { createServer } from 'node:http'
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
    host?.length === 1 &&
    (host[0] === '127.0.0.1:' + port || host[0] === 'localhost:' + port) &&
    origin?.length === 1 &&
    origins.has(origin[0])

  const unload = async () => {
    const old = loaded
    loaded = undefined
    clearTimeout(old?.timer)
    await old?.worker.close()
  }

  const server = createServer((req, res) => {
    if (!allowed(req)) return res.writeHead(403).end()
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin)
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
    const url = new URL(req.url, 'http://localhost')
    const build = url.searchParams.get('build')
    if (!allowed(req) || url.pathname !== '/neural/live' || !Object.hasOwn(config.builds, build ?? ''))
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

    const ready = ({ side, still }) => send({ op: 'ready', build, side, fps: FPS }, still)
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
          turn = speech.id
          speech = undefined
          return worker.speak(turn, data)
        }
        const { op, id, samples } = JSON.parse(data.toString())
        if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) return fail('protocol')
        if (op === 'stop') {
          if (turn === id) turn = undefined
          return worker.stop(id)
        }
        if (op !== 'speech' || speech || !Number.isInteger(samples) || samples < 1 || 2 * samples > MAX_SPEECH)
          return fail('protocol')
        if (turn) worker.stop(turn)
        turn = undefined
        speech = { id, samples }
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
    async listen(wanted) {
      await new Promise((resolve, reject) => server.once('error', reject).listen(wanted, '127.0.0.1', resolve))
      port = server.address().port
      return port
    },
    async close() {
      for (const ws of sockets.clients) ws.terminate()
      await Promise.all([loading.then(unload), new Promise((resolve) => server.close(resolve))])
    },
  }
}

const HEADS = new Set(['jane', 'jack', 'john', 'sasha'])

/** The config names commands to run, so mistakes in it must stop the host, not surprise somebody later. */
export function readConfig(text, destination) {
  const { origins = ['http://localhost:5173', 'http://127.0.0.1:5173'], ssh, builds = {} } = JSON.parse(text)
  if (!Array.isArray(origins) || origins.some((origin) => !URL.canParse(origin) || new URL(origin).origin !== origin))
    throw Error('origins: list exact page origins, such as http://localhost:5173')
  if (ssh !== undefined && !destination.test(ssh)) throw Error('ssh: expected a destination such as user@host')
  for (const [id, { command, head } = {}] of Object.entries(builds)) {
    if (!Object.hasOwn(DRIVERS, id)) throw Error('builds: no driver for ' + id)
    if (typeof command !== 'string' || !command.trim()) throw Error(id + ': add the command that starts its worker')
    if (!HEADS.has(head)) throw Error(id + ': head must be one of ' + [...HEADS].join(', '))
  }
  return { origins, ssh, builds }
}
