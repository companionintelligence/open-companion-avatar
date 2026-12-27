#!/usr/bin/env node
/** Optional persistent Kokoro pair for the loopback museum guide. No network listener or Hub access. */
import { chmodSync, lstatSync, realpathSync, unlinkSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { dirname, isAbsolute, join, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { speechWorkers, startWorker } from '../live-stories/speechWorkers.mjs'
import { synthesize } from '../live-stories/voiceFailover.mjs'
import { timedSpeech } from '../live-stories/timedSpeech.mjs'

const voice = 'bf_emma'
const maxRequest = 4096
const maxResponse = 8 * 1024 * 1024
const status = { ready: true, voice, rate: 24000, protocol: 1 }
const unavailable = () => Error('Museum speech unavailable')

function check(ok) {
  if (!ok) throw unavailable()
}

// Require a real, owner-only directory. Canonicalize /tmp on macOS, then check the
// actual socket again before every connection, including the initial handshake.
function socketAddress(path) {
  check(
    typeof process.getuid === 'function' &&
      typeof path === 'string' &&
      isAbsolute(path) &&
      !path.includes('\0')
  )
  const dir = dirname(path)
  const info = lstatSync(dir)
  check(info.isDirectory() && info.uid === process.getuid() && (info.mode & 0o777) === 0o700)
  const address = join(realpathSync(dir), basename(path))
  check(Buffer.byteLength(address) <= 102 && !['.', '..'].includes(basename(path)))
  return address
}

function endpoint(path, opening) {
  const address = socketAddress(path)
  const stat = lstatSync(address, { throwIfNoEntry: false })
  if (opening) check(!stat)
  else check(stat?.isSocket() && stat.uid === process.getuid() && (stat.mode & 0o777) === 0o600)
  return address
}

function phrase(input) {
  check(
    input?.voice === voice && typeof input.text === 'string' && input.text.trim() && input.text.length <= 320
  )
  return { voice, text: input.text }
}

function clip(row) {
  // Reject silent audio or a bad phoneme clock before the worker can win the
  // failover race. Return the original timings for guide.mjs to map as usual.
  const { bytes } = timedSpeech(row)
  check(bytes.toString('base64') === row.pcm && row.ipa.every((unit) => unit.length === 3))
  return { pcm: row.pcm, rate: row.rate, ipa: row.ipa }
}

export function pairedSpeech(start = startWorker) {
  const env = { HF_HUB_OFFLINE: '1' }
  for (const name of [
    'HOME',
    'PATH',
    'LANG',
    'LC_ALL',
    'TMPDIR',
    'HF_HOME',
    'HF_HUB_CACHE',
    'XDG_CACHE_HOME',
    'TORCH_HOME',
    'AVATAR_TTS_THREADS',
    'AVATAR_JUNE_ONNX_DIR',
    'OPENBLAS_NUM_THREADS',
    'AVATAR_VOICES',
    'OMP_NUM_THREADS',
    'VECLIB_MAXIMUM_THREADS'
  ]) {
    if (process.env[name]) env[name] = process.env[name]
  }
  // Give the timed ONNX worker one short phrase before duplicating CPU work.
  // A refusal or invalid clock still releases the spare immediately.
  const hedgeMs = env.AVATAR_JUNE_ONNX_DIR ? 340 : 75
  return speechWorkers(
    'tts',
    true,
    (kind, stopped) => {
      const worker = start(kind, stopped, env, true)
      return { ready: worker.ready, call: async (input, signal) => clip(await worker.call(input, signal)) }
    },
    hedgeMs
  )
}

async function decode(stream, max) {
  const length = Number(stream.headers['content-length'])
  check(Number.isInteger(length) && length > 0 && length <= max)
  const parts = []
  let size = 0
  for await (const part of stream) {
    size += part.length
    check(size <= length)
    parts.push(part)
  }
  check(size === length && stream.complete)
  return JSON.parse(Buffer.concat(parts, size).toString('utf8'))
}

async function exchange(socketPath, input, signal) {
  signal.throwIfAborted()
  const body = input && JSON.stringify(phrase(input))
  const options = {
    socketPath: endpoint(socketPath, false),
    path: body ? '/v1/speech' : '/v1/health',
    method: body ? 'POST' : 'GET',
    agent: false,
    headers: body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {},
    signal: AbortSignal.any([signal, AbortSignal.timeout(body ? 20_000 : 1500)])
  }
  const res = await new Promise((resolve, reject) => {
    const req = request(options, resolve)
    req.once('error', reject)
    req.end(body)
  })
  try {
    check(res.statusCode === 200 && res.headers['content-type'] === 'application/json')
    const row = await decode(res, body ? maxResponse : 512)
    signal.throwIfAborted()
    if (body) return clip(row)
    check(Object.entries(status).every(([k, v]) => row?.[k] === v))
  } finally {
    res.destroy()
  }
}

export function museumSpeech(
  socketPath = process.env.AVATAR_MUSEUM_SPEECH_SOCKET,
  backupPath = process.env.AVATAR_MUSEUM_SPEECH_BACKUP_SOCKET
) {
  if (backupPath !== undefined) {
    // Pin both private directories before probing either service. One socket
    // may be absent during restart, but aliases must never double-submit.
    const primary = socketAddress(socketPath)
    const backup = socketAddress(backupPath)
    check(primary !== backup)
    const a = lstatSync(primary, { throwIfNoEntry: false })
    const b = lstatSync(backup, { throwIfNoEntry: false })
    check(!a?.isSymbolicLink() && !b?.isSymbolicLink() && (!a || !b || a.dev !== b.dev || a.ino !== b.ino))
    const health = (signal = new AbortController().signal) =>
      Promise.any([exchange(primary, null, signal), exchange(backup, null, signal)])
    return {
      ready: health(),
      health,
      async call(input, signal) {
        const job = phrase(input)
        return synthesize(
          (scoped) => exchange(primary, job, scoped),
          (scoped) => exchange(backup, job, scoped),
          signal
        )
      }
    }
  }
  if (socketPath === undefined) return speechWorkers('tts')
  const health = (signal = new AbortController().signal) => exchange(socketPath, null, signal)
  return {
    ready: health(),
    health,
    call: async (input, signal) => exchange(socketPath, phrase(input), signal)
  }
}

export async function serveSpeechPool(path, start = pairedSpeech) {
  const address = endpoint(path, true)
  const workers = start()
  const deadline = AbortSignal.timeout(60_000)
  const expired = new Promise((_, reject) =>
    deadline.addEventListener('abort', () => reject(unavailable()), { once: true })
  )
  await Promise.race([workers.ready, expired])
  clip(await Promise.race([workers.call({ text: 'The museum is ready.', voice }, deadline), expired]))
  check(endpoint(path, true) === address)

  let active = 0
  const server = createServer({ maxHeaderSize: 4096 }, async (req, res) => {
    const send = (code, data) => {
      const json = JSON.stringify(data)
      check(Buffer.byteLength(json) <= maxResponse)
      res.writeHead(code, {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(json),
        'Cache-Control': 'no-store',
        Connection: 'close'
      })
      res.end(json)
    }
    const abort = new AbortController()
    res.once('close', () => abort.abort())
    try {
      if (req.method === 'GET' && req.url === '/v1/health') return send(200, status)
      check(
        req.method === 'POST' &&
          req.url === '/v1/speech' &&
          req.headers['content-type'] === 'application/json'
      )
      const input = await decode(req, maxRequest)
      check(Object.keys(input).length === 2)
      const job = phrase(input)
      if (active >= 4) return send(503, {})
      const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(20_000)])
      signal.throwIfAborted()
      active++
      try {
        const output = await workers.call(job, signal)
        signal.throwIfAborted()
        send(200, clip(output))
      } finally {
        active--
      }
    } catch {
      if (!res.destroyed && !res.headersSent) send(503, {})
    }
  })
  server.maxConnections = 12
  server.maxRequestsPerSocket = 1
  server.on('connection', (socket) => {
    const timeout = setTimeout(() => socket.destroy(), 22_000)
    socket.once('close', () => clearTimeout(timeout))
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(address, () => {
      server.off('error', reject)
      resolve()
    })
  })
  const own = lstatSync(address)
  const removeOwnSocket = () => {
    const current = lstatSync(address, { throwIfNoEntry: false })
    if (current?.isSocket() && current.dev === own.dev && current.ino === own.ino) unlinkSync(address)
  }
  process.once('exit', removeOwnSocket)
  server.once('close', () => process.off('exit', removeOwnSocket))
  try {
    chmodSync(address, 0o600)
    endpoint(address, false)
    return server
  } catch (error) {
    server.close()
    throw error
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.umask(0o077)
  for (const event of ['SIGINT', 'SIGTERM']) process.once(event, () => process.exit(0))
  try {
    await serveSpeechPool(process.env.AVATAR_MUSEUM_SPEECH_SOCKET)
    console.log('Museum speech pool ready')
  } catch {
    console.error('Museum speech pool startup failed')
    process.exit(1)
  }
}
