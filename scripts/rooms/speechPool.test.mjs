import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, request } from 'node:http'
import { readWorkerLine, serialSpeech } from '../live-stories/speechWorkers.mjs'
import { spoken } from './guide.mjs'
import { configuredSpeech, museumSpeech, pairedSpeech, serveSpeechPool } from './speechPool.mjs'

const pcm = Buffer.from(new Int16Array(12000).fill(2000, 0, 9600).buffer).toString('base64')
const clip = {
  pcm,
  rate: 24000,
  ipa: [
    [-0.025, 'b', 0.15],
    [0.125, 'I', 0.25]
  ]
}
const phrase = { text: 'The tape spins.', voice: 'bf_emma' }
const timed = () => AbortSignal.timeout(2500)
const unix = test.skipIf(typeof process.getuid !== 'function')
let dir, path, server, spare

beforeEach(() => {
  vi.stubEnv('AVATAR_MUSEUM_EARLY_SCENE', undefined)
  dir = mkdtempSync(join(tmpdir(), 'museum-'))
  chmodSync(dir, 0o700)
  path = join(dir, 'june.sock')
})

async function stop() {
  if (!server) return
  const stopped = new Promise((resolve) => server.close(resolve))
  server.closeAllConnections()
  await stopped
  server = undefined
}

afterEach(async () => {
  await stop()
  if (spare) {
    server = spare
    spare = undefined
    await stop()
  }
  rmSync(dir, { recursive: true, force: true })
  vi.unstubAllEnvs()
})

async function serve(call = async () => clip) {
  server = await serveSpeechPool(path, () => ({ ready: Promise.resolve(), call }))
  const client = museumSpeech(path)
  await client.ready
  return client
}

function post(payload) {
  const body = JSON.stringify(payload)
  return new Promise((resolve, reject) => {
    const req = request(
      {
        socketPath: path,
        method: 'POST',
        path: '/v1/speech',
        agent: false,
        signal: timed(),
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }
      },
      (res) => {
        res.resume()
        resolve(res.statusCode)
      }
    )
    req.on('error', reject)
    req.end(body)
  })
}

unix('both guide clients reuse a primed Emma worker with unchanged PCM and mouth timings', async () => {
  const call = vi.fn(async () => ({ ...clip, internal: 'private' }))
  const first = await serve(call)
  const second = museumSpeech(path)
  await second.ready
  expect(lstatSync(path).mode & 0o777).toBe(0o600)
  expect(call.mock.calls[0][0]).toEqual({ voice: 'bf_emma', text: 'The museum is ready.' })
  for (const client of [first, second]) {
    const row = await client.call(phrase, timed())
    expect(row).toEqual(clip)
    expect(spoken(row)).toEqual(spoken(clip))
  }
  expect(call).toHaveBeenCalledTimes(3)
})

unix('an absent, unsafe, stale or replaced socket never falls back to a private guide process', async () => {
  const start = vi.fn()
  await expect(museumSpeech(path).ready).rejects.toThrow()
  await expect(museumSpeech('').ready).rejects.toThrow()
  await expect(serveSpeechPool('relative.sock', start)).rejects.toThrow()
  chmodSync(dir, 0o755)
  await expect(serveSpeechPool(path, start)).rejects.toThrow()
  chmodSync(dir, 0o700)
  writeFileSync(path, 'preserve')
  await expect(serveSpeechPool(path, start)).rejects.toThrow()
  expect(readFileSync(path, 'utf8')).toBe('preserve')
  rmSync(path)
  const client = await serve()
  await expect(serveSpeechPool(path, start)).rejects.toThrow()
  const alias = join(dir, 'alias.sock')
  symlinkSync(path, alias)
  await expect(museumSpeech(alias).ready).rejects.toThrow()
  chmodSync(path, 0o666)
  await expect(client.call(phrase, timed())).rejects.toThrow()
  chmodSync(path, 0o600)
  chmodSync(dir, 0o750)
  await expect(client.health()).rejects.toThrow()
  chmodSync(dir, 0o700)
  await client.health()
  await stop()
  expect(existsSync(path)).toBe(false)
  await expect(client.health()).rejects.toThrow()
  await expect(client.call(phrase, timed())).rejects.toThrow()
  expect(start).not.toHaveBeenCalled()
})

unix('speech service refuses malformed, silent or failed startup before binding', async () => {
  for (const bad of [
    { ...clip, ipa: [[0, 'b', 0]] },
    { ...clip, pcm: 'AAA=' },
    { ...clip, rate: 16000 }
  ]) {
    await expect(
      serveSpeechPool(path, () => ({ ready: Promise.resolve(), call: async () => bad }))
    ).rejects.toThrow()
    expect(existsSync(path)).toBe(false)
  }
  await expect(serveSpeechPool(path, () => ({ ready: Promise.reject(Error('failed')) }))).rejects.toThrow()
})

unix('early startup waits for a concurrent pool without replaying speech or later probes', async () => {
  vi.stubEnv('AVATAR_MUSEUM_EARLY_SCENE', '1')
  const client = museumSpeech(path)
  const ready = expect(client.ready).resolves.toBeUndefined()
  const call = vi.fn(async () => clip)
  server = await serveSpeechPool(path, () => ({ ready: Promise.resolve(), call }))
  await ready
  expect(call).toHaveBeenCalledTimes(1) // only the service's own preflight
  expect(await client.call(phrase, timed())).toEqual(clip)
  expect(call).toHaveBeenCalledTimes(2)
  await stop()
  await expect(client.health()).rejects.toThrow()
  await expect(client.call(phrase, timed())).rejects.toThrow()
})

unix('early startup waits for owner-only bind permissions before connecting', async () => {
  await serve()
  const received = vi.fn()
  server.on('request', received)
  chmodSync(path, 0o700)
  vi.stubEnv('AVATAR_MUSEUM_EARLY_SCENE', '1')
  const ready = expect(museumSpeech(path).ready).resolves.toBeUndefined()
  expect(received).not.toHaveBeenCalled()
  chmodSync(path, 0o600)
  await ready
  expect(received).toHaveBeenCalledTimes(1)
})

unix('early startup rejects unsafe paths and invalid health replies without retry', async () => {
  vi.stubEnv('AVATAR_MUSEUM_EARLY_SCENE', '1')
  chmodSync(dir, 0o750)
  await expect(museumSpeech(path).ready).rejects.toThrow()
  chmodSync(dir, 0o700)
  writeFileSync(path, 'not a socket')
  await expect(museumSpeech(path).ready).rejects.toThrow()
  rmSync(path)
  const received = vi.fn((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': 2 })
    res.end('{}')
  })
  server = createServer(received)
  await new Promise((resolve) => server.listen(path, resolve))
  chmodSync(path, 0o660)
  await expect(museumSpeech(path).ready).rejects.toThrow()
  expect(received).not.toHaveBeenCalled()
  chmodSync(path, 0o600)
  await expect(museumSpeech(path).ready).rejects.toThrow()
  expect(received).toHaveBeenCalledTimes(1)
})

unix('early startup has a bounded wait for an absent pool', async () => {
  vi.useFakeTimers()
  try {
    vi.stubEnv('AVATAR_MUSEUM_EARLY_SCENE', '1')
    const expired = expect(museumSpeech(path).ready).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(45_000)
    await expired
  } finally {
    vi.useRealTimers()
  }
})

unix('a late spare can win startup but cannot become an alias for a second submission', async () => {
  vi.stubEnv('AVATAR_MUSEUM_EARLY_SCENE', '1')
  const backup = join(dir, 'spare.sock')
  const client = museumSpeech(path, backup)
  const ready = expect(client.ready).resolves.toBeUndefined()
  const call = vi.fn(async () => clip)
  server = await serveSpeechPool(backup, () => ({ ready: Promise.resolve(), call }))
  await ready
  symlinkSync(backup, path)
  await expect(client.call(phrase, timed())).rejects.toThrow()
  expect(call).toHaveBeenCalledTimes(1)
})

unix('request size, voice and operation restrictions apply even to a raw socket client', async () => {
  const call = vi.fn(async () => clip)
  const client = await serve(call)
  for (const bad of [
    { prepare: true },
    { ...phrase, voice: 'other' },
    { ...phrase, text: ' ' },
    { ...phrase, text: 'x'.repeat(321) },
    { ...phrase, target: 'external' }
  ]) {
    expect(await post(bad)).toBe(503)
  }
  // A rejected Content-Length can close the socket before the entire request has left the client.
  const oversized = await post({ ...phrase, text: 'x'.repeat(10000) }).catch((e) => e.code)
  expect([503, 'EPIPE', 'ECONNRESET']).toContain(oversized)
  await expect(client.call({ ...phrase, voice: 'other' }, timed())).rejects.toThrow()
  expect(call).toHaveBeenCalledTimes(1)
})

unix('a valid spare wins over malformed IPA, and worker environments contain no Hub keys', async () => {
  vi.stubEnv('AVATAR_HUB_INFERENCE_KEY', 'fixture-secret')
  vi.stubEnv('HF_TOKEN', 'fixture-secret')
  vi.stubEnv('AVATAR_VOICES', 'fixture-voices')
  vi.stubEnv('AVATAR_JUNE_ONNX_DIR', '/fixture/june')
  const primary = vi.fn(async () => ({ ...clip, ipa: [[0, 'b', -1]] }))
  const backup = vi.fn(async () => clip)
  let n = 0
  const start = vi.fn((kind, stopped, env, guarded) => {
    expect(guarded).toBe(true)
    expect(kind).toBe('tts')
    expect(env.AVATAR_VOICES).toBe('fixture-voices')
    expect(env.AVATAR_JUNE_ONNX_DIR).toBe('/fixture/june')
    expect(Object.values(env)).not.toContain('fixture-secret')
    return { ready: Promise.resolve(), call: n++ ? backup : primary }
  })
  const team = pairedSpeech(start)
  await team.ready
  expect(await team.call(phrase, timed())).toEqual(clip)
  expect(start).toHaveBeenCalledTimes(2)
  expect(primary).toHaveBeenCalledOnce()
  expect(backup).toHaveBeenCalledOnce()
})

test('the unconfigured pool keeps both workers and ignores inherited private options', async () => {
  vi.stubEnv('AVATAR_MUSEUM_SPEECH_MODE', undefined)
  vi.stubEnv('AVATAR_JUNE_FAST_G2P', '1')
  vi.stubEnv('AVATAR_JUNE_COLD_START', '1')
  const start = vi.fn(() => ({ ready: Promise.resolve(), call: async () => clip }))
  await configuredSpeech(start).ready
  expect(start).toHaveBeenCalledTimes(2)
  for (const [, , env, guarded] of start.mock.calls) {
    expect(guarded).toBe(true)
    expect(env).not.toHaveProperty('AVATAR_JUNE_FAST_G2P')
    expect(env).not.toHaveProperty('AVATAR_JUNE_COLD_START')
  }
})

test('direct progressive startup spends the first synthesis on the visitor and checks its timings', async () => {
  vi.stubEnv('AVATAR_MUSEUM_SPEECH_SOCKET', undefined)
  vi.stubEnv('AVATAR_MUSEUM_SPEECH_BACKUP_SOCKET', undefined)
  vi.stubEnv('AVATAR_MUSEUM_SPEECH_MODE', 'progressive')
  vi.stubEnv('AVATAR_JUNE_ONNX_DIR', dir)
  vi.stubEnv('AVATAR_HUB_INFERENCE_KEY', 'fixture-secret')
  const call = vi.fn(async () => clip)
  const start = vi.fn(() => ({ ready: Promise.resolve(), call }))
  const client = museumSpeech(undefined, undefined, start)
  await client.ready
  expect(start).toHaveBeenCalledOnce()
  expect(start.mock.calls[0][2].AVATAR_JUNE_FAST_G2P).toBe('1')
  expect(Object.values(start.mock.calls[0][2])).not.toContain('fixture-secret')
  expect(call).not.toHaveBeenCalled()
  expect(await client.call(phrase, timed())).toEqual(clip)
  expect(call).toHaveBeenCalledOnce()
  expect(call.mock.calls[0][0]).toEqual(phrase)
  call.mockResolvedValueOnce({ ...clip, ipa: [[0, 'x', -1]] })
  await expect(client.call(phrase, timed())).rejects.toThrow()
})

unix.each(['single', 'progressive', 'progressive-cold'])(
  '%s starts one guarded worker and keeps the socket contract',
  async (mode) => {
    vi.stubEnv('AVATAR_MUSEUM_SPEECH_MODE', mode)
    vi.stubEnv('AVATAR_JUNE_ONNX_DIR', dir)
    vi.stubEnv('AVATAR_JUNE_FAST_G2P', 'fixture-secret')
    vi.stubEnv('AVATAR_JUNE_COLD_START', 'fixture-secret')
    vi.stubEnv('AVATAR_HUB_INFERENCE_KEY', 'fixture-secret')
    vi.stubEnv('HF_TOKEN', 'fixture-secret')
    const call = vi.fn(async () => clip)
    const start = vi.fn(() => ({ ready: Promise.resolve(), call }))
    server = await serveSpeechPool(path, () => configuredSpeech(start))
    expect(start).toHaveBeenCalledTimes(1)
    const [kind, , env, guarded] = start.mock.calls[0]
    expect(kind).toBe('tts')
    expect(guarded).toBe(true)
    expect(env.HF_HUB_OFFLINE).toBe('1')
    expect(env.AVATAR_JUNE_ONNX_DIR).toBe(dir)
    expect(env.AVATAR_JUNE_FAST_G2P).toBe(mode === 'single' ? undefined : '1')
    expect(env.AVATAR_JUNE_COLD_START).toBe(mode === 'progressive-cold' ? '1' : undefined)
    expect(env).not.toHaveProperty('AVATAR_MUSEUM_SPEECH_MODE')
    expect(Object.values(env)).not.toContain('fixture-secret')
    const client = museumSpeech(path)
    await client.ready
    expect(call).toHaveBeenCalledTimes(1)
    expect(await client.call(phrase, timed())).toEqual(clip)
    call.mockResolvedValueOnce({ ...clip, ipa: [[0, 'x', -1]] })
    await expect(client.call(phrase, timed())).rejects.toThrow()
    expect(await client.call(phrase, timed())).toEqual(clip)
    expect(call).toHaveBeenCalledTimes(4)
  }
)

test('unsupported modes and missing single-worker model paths fail before starting Python', () => {
  const start = vi.fn()
  for (const [mode, directory] of [
    ['unsupported', dir],
    ['single', undefined],
    ['progressive', 'relative/path'],
    ['progressive-cold', undefined]
  ]) {
    vi.stubEnv('AVATAR_MUSEUM_SPEECH_MODE', mode)
    vi.stubEnv('AVATAR_JUNE_ONNX_DIR', directory)
    expect(() => configuredSpeech(start)).toThrow()
  }
  expect(start).not.toHaveBeenCalled()
})

unix('overload stays bounded, disconnect cancels work, and later speech uses a fresh reply', async () => {
  let waiting = 0
  const call = async (input, signal) => {
    if (input.text !== 'Wait') return clip
    waiting++
    return new Promise((_, reject) => {
      signal.addEventListener(
        'abort',
        () => {
          waiting--
          reject(signal.reason)
        },
        { once: true }
      )
    })
  }
  const client = await serve(call)
  const controller = new AbortController()
  const blocked = Promise.allSettled(
    Array.from({ length: 4 }, () => client.call({ ...phrase, text: 'Wait' }, controller.signal))
  )
  await vi.waitFor(() => expect(waiting).toBe(4))
  await expect(client.call(phrase, timed())).rejects.toThrow()
  controller.abort()
  expect((await blocked).every((x) => x.status === 'rejected')).toBe(true)
  await vi.waitFor(() => expect(waiting).toBe(0))
  expect(await client.call(phrase, timed())).toEqual(clip)
})

test('a cancelled request cannot leave a stalled child holding the worker forever', async () => {
  vi.useFakeTimers()
  try {
    let close
    const terminate = vi.fn(() => close({ done: true }))
    const lines = {
      next: () =>
        new Promise((resolve) => {
          close = resolve
        })
    }
    const read = vi
      .fn()
      .mockResolvedValueOnce({ ready: true })
      .mockImplementation(async () => {
        const row = await readWorkerLine(lines, terminate, 20000)
        if (row.done) throw Error('closed')
        return row.value
      })
    const worker = serialSpeech(read, vi.fn())
    const visitor = new AbortController()
    const pending = worker.call(phrase, visitor.signal)
    const failure = expect(pending).rejects.toThrow('closed')
    await vi.advanceTimersByTimeAsync(1)
    visitor.abort()
    await vi.advanceTimersByTimeAsync(19999)
    await failure
    expect(terminate).toHaveBeenCalledTimes(1)
    await readWorkerLine({ next: async () => ({ done: false, value: clip }) }, terminate, 20000)
    await vi.advanceTimersByTimeAsync(20000)
    expect(terminate).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
  }
})

async function dual(call) {
  const backup = join(dir, 'second.sock')
  spare = await serveSpeechPool(backup, () => ({
    ready: Promise.resolve(),
    call
  }))
  vi.stubEnv('AVATAR_MUSEUM_SPEECH_SOCKET', path)
  vi.stubEnv('AVATAR_MUSEUM_SPEECH_BACKUP_SOCKET', backup)
  const client = museumSpeech()
  await client.ready
  return client
}

unix('backup needs an explicit private primary and refuses aliases and network destinations', async () => {
  await serve()
  vi.stubEnv('AVATAR_MUSEUM_SPEECH_SOCKET', undefined)
  vi.stubEnv('AVATAR_MUSEUM_SPEECH_BACKUP_SOCKET', path)
  expect(() => museumSpeech()).toThrow()
  expect(() => museumSpeech(path, path)).toThrow()
  expect(() => museumSpeech(path, dir + '/./june.sock')).toThrow()
  const alias = join(dir, 'alias.sock')
  symlinkSync(path, alias)
  expect(() => museumSpeech(path, alias)).toThrow()
  expect(() => museumSpeech(path, 'https://example.invalid')).toThrow()
})

unix('a warm spare handles missing primary at startup and both endpoints are rechecked', async () => {
  const call = vi.fn(async () => clip)
  const client = await dual(call)
  await client.health()
  expect(await client.call(phrase, timed())).toEqual(clip)
  expect(call).toHaveBeenCalledTimes(2)
  chmodSync(join(dir, 'second.sock'), 0o666)
  await expect(client.health()).rejects.toThrow()
  await expect(client.call(phrase, timed())).rejects.toThrow()
  await expect(museumSpeech().ready).rejects.toThrow()
  expect(call).toHaveBeenCalledTimes(2)
})

unix('a slow primary is cancelled when the spare wins with its own clock', async () => {
  let cancelled = false
  await serve(async (input, signal) => {
    if (input.text !== phrase.text) return clip
    return new Promise((_, reject) => {
      signal.addEventListener(
        'abort',
        () => {
          cancelled = true
          reject(signal.reason)
        },
        { once: true }
      )
    })
  })
  const other = {
    ...clip,
    ipa: [
      [0, 'p', 0.15],
      [0.15, 'I', 0.2]
    ]
  }
  const call = vi.fn(async () => other)
  const client = await dual(call)
  const result = client.call(phrase, timed())
  await new Promise((resolve) => setTimeout(resolve, 15))
  expect(call).toHaveBeenCalledOnce() // service preparation only
  expect(await result).toEqual(other)
  await vi.waitFor(() => expect(cancelled).toBe(true))
  expect(await client.call({ ...phrase, text: 'Next.' }, timed())).toEqual(clip)
})

unix('bad primary timings release the spare and a stopped primary does not break health', async () => {
  await serve(async (input) => (input.text === phrase.text ? { ...clip, ipa: [[0, 'b', -1]] } : clip))
  const backup = vi.fn(async () => clip)
  const client = await dual(backup)
  expect(await client.call(phrase, timed())).toEqual(clip)
  await stop()
  await client.health()
  expect(await client.call(phrase, timed())).toEqual(clip)
  const controller = new AbortController()
  controller.abort()
  await expect(client.call(phrase, controller.signal)).rejects.toThrow()
  await expect(client.call({ ...phrase, voice: 'wrong' }, timed())).rejects.toThrow()
  expect(backup).toHaveBeenCalledTimes(3)
})

test('the timed June pair avoids duplicate work on short phrases and recovers a stall', async () => {
  vi.useFakeTimers()
  vi.stubEnv('AVATAR_JUNE_ONNX_DIR', '/fixture/june')
  const primary = vi
    .fn()
    .mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(clip), 240)))
    .mockImplementation(() => new Promise(() => {}))
  const backup = vi.fn(async () => clip)
  let count = 0
  try {
    const team = pairedSpeech(() => ({ ready: Promise.resolve(), call: count++ ? backup : primary }))
    await team.ready
    const signal = new AbortController().signal
    const fast = team.call(phrase, signal)
    await vi.advanceTimersByTimeAsync(400)
    expect(await fast).toEqual(clip)
    expect(backup).not.toHaveBeenCalled()
    const slow = team.call(phrase, signal)
    await vi.advanceTimersByTimeAsync(339)
    expect(backup).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(await slow).toEqual(clip)
    expect(backup).toHaveBeenCalledOnce()
  } finally {
    vi.useRealTimers()
  }
})
