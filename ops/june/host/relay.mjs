import { closeSync, constants, fstatSync, openSync, readFileSync, lstatSync } from 'node:fs'
import { dirname, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { localHost } from './host.mjs'

const url = 'wss://opencompanion.org/api/june/host'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const limits = { chat: 1, tts: 2, health: 2 }
const deadlines = { chat: 20000, tts: 12000, health: 3000 }
const payloadLimit = 48 * 1024
const replyLimit = 6 * 1024 * 1024

function check(ok) {
  if (!ok) throw Error('Invalid host input')
}

export function readSecret(file) {
  check(isAbsolute(file))
  const parent = lstatSync(dirname(file))
  check(parent.isDirectory() && parent.uid === process.getuid() && !(parent.mode & 0o077))
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const meta = fstatSync(fd)
    check(meta.isFile() && meta.uid === process.getuid() && !(meta.mode & 0o077) && meta.size <= 258)
    const text = readFileSync(fd, 'utf8').replace(/\r?\n$/, '')
    check(/^[a-zA-Z0-9_-]{32,256}$/.test(text))
    return text
  } finally {
    closeSync(fd)
  }
}

function shape(obj, keys) {
  check(
    obj &&
      typeof obj === 'object' &&
      !Array.isArray(obj) &&
      Object.keys(obj).length === keys.length &&
      keys.every((key) => Object.hasOwn(obj, key))
  )
}
function plain(s) {
  check(typeof s === 'string' && s.trim().length && !s.includes('\0'))
}

export function validate(msg) {
  check(typeof msg?.id === 'string' && uuid.test(msg.id))
  if (msg.op === 'health' || msg.op === 'cancel') return shape(msg, ['id', 'op'])
  if (msg.op === 'tts') {
    shape(msg, ['id', 'op', 'text'])
    plain(msg.text)
    check(msg.text.length <= 320)
    return
  }
  shape(msg, ['id', 'op', 'messages'])
  check(msg.op === 'chat')
  const { messages } = msg
  check(Array.isArray(messages) && messages.length >= 2 && messages.length <= 12)
  let size = 0
  for (const [i, m] of messages.entries()) {
    shape(m, ['role', 'content'])
    check(i === 0 ? m.role === 'system' : ['user', 'assistant'].includes(m.role))
    plain(m.content)
    size += m.content.length
  }
  check(messages.at(-1).role === 'user' && size <= 7600)
}

// A new transport always owns a fresh set of jobs. Never replay a visitor's
// request across a reconnect, even if the worker uses the same request ID.
export function dispatcher(host, send) {
  const jobs = new Map()
  let closed = false
  function receive(frame) {
    if (closed || typeof frame !== 'string' || Buffer.byteLength(frame) > payloadLimit) return
    let msg
    try {
      msg = JSON.parse(frame)
      validate(msg)
    } catch {
      if (typeof msg?.id === 'string' && uuid.test(msg.id) && !jobs.has(msg.id))
        send({ id: msg.id, type: 'error', status: 502 })
      return
    }
    const { id, op } = msg
    if (op === 'cancel') {
      jobs.get(id)?.control.abort()
      return
    }
    if (jobs.has(id)) return
    const active = Array.from(jobs.values()).filter((job) => job.op === op)
    if (active.length >= limits[op]) return send({ id, type: 'error', status: 429 })
    const control = new AbortController()
    jobs.set(id, { op, control })
    const signal = AbortSignal.any([control.signal, AbortSignal.timeout(deadlines[op])])
    const emit = (row) => {
      signal.throwIfAborted()
      send({ id, ...row })
    }
    Promise.resolve()
      .then(() => {
        signal.throwIfAborted()
        return host[op](signal, msg, emit)
      })
      .then(emit)
      .catch(() => {
        if (!closed && !control.signal.aborted) send({ id, type: 'error', status: 503 })
      })
      .finally(() => {
        control.abort()
        jobs.delete(id)
      })
  }
  return {
    receive,
    close() {
      closed = true
      for (const job of jobs.values()) job.control.abort()
    },
  }
}

export function connect(WebSocket, secret, host, signal, notice = () => {}) {
  signal.throwIfAborted()
  const ws = new WebSocket(url, {
    headers: { Authorization: 'Bearer ' + secret },
    handshakeTimeout: 8000,
    followRedirects: false,
    maxPayload: payloadLimit,
    perMessageDeflate: false,
    rejectUnauthorized: true,
  })
  return new Promise((resolve) => {
    const stop = () => ws.terminate()
    const send = (text) => {
      if (ws.readyState !== 1) return
      if (Buffer.byteLength(text) > replyLimit || ws.bufferedAmount > replyLimit) return stop()
      try {
        ws.send(text, (err) => {
          if (err) stop()
        })
      } catch {
        stop()
      }
    }
    const tasks = dispatcher(host, (row) => send(JSON.stringify(row)))
    let heartbeat, last, opened
    signal.addEventListener('abort', stop, { once: true })
    ws.on('open', () => {
      last = opened = Date.now()
      notice('connected')
      heartbeat = setInterval(() => {
        if (Date.now() - last > 45000) stop()
        else send('ping')
      }, 15000)
    })
    ws.on('message', (data, binary) => {
      if (binary) return stop()
      const frame = data.toString('utf8')
      if (frame === 'pong') last = Date.now()
      else tasks.receive(frame)
    })
    ws.on('error', stop)
    ws.once('close', () => {
      tasks.close()
      clearInterval(heartbeat)
      signal.removeEventListener('abort', stop)
      if (opened) notice('disconnected')
      resolve(opened && Date.now() - opened > 30000)
    })
  })
}

async function main() {
  const { default: WebSocket } = await import('ws')
  const host = localHost()
  const exit = new AbortController()
  for (const name of ['SIGINT', 'SIGTERM']) process.once(name, () => exit.abort())
  let delay = 1000
  while (!exit.signal.aborted) {
    try {
      const secret = readSecret(process.env.JUNE_RELAY_FILE)
      const stable = await connect(WebSocket, secret, host, exit.signal, (message) => console.log(message))
      if (stable) delay = 1000
    } catch {
      /* Transport errors and headers must never enter a log. */
    }
    if (!exit.signal.aborted)
      await wait(delay + Math.random() * 500, undefined, {
        signal: exit.signal,
      }).catch(() => {})
    delay = Math.min(30000, delay * 2)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main().catch(() => {
    process.exitCode = 1
  })
