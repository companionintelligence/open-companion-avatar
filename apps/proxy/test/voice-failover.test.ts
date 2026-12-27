import { afterEach, describe, expect, it, vi } from 'vitest'

import { resolveConfig } from '../src/config.js'
import { createApp } from '../src/server.js'
import { warmTimedSpeech } from '../src/upstreams/headtts.js'
import { localBackup } from '../src/upstreams/voiceRace.js'
import { pcmToWav, warmLocalAsr } from '../src/upstreams/whisper.js'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

function enable() {
  vi.stubEnv('APP_STT_URL', 'http://127.0.0.1:8111')
  vi.stubEnv('APP_STT_BACKUP_PORT', '8112')
  vi.stubEnv('APP_TTS_UPSTREAM', 'headtts')
  vi.stubEnv('APP_TTS_URL', 'http://127.0.0.1:8113')
  vi.stubEnv('APP_TTS_BACKUP_PORT', '8114')
}
const clip = Uint8Array.from([0, 0, 1, 0, 2, 2])
const audio = Buffer.from(pcmToWav(clip.buffer, 24000, 's16le')).toString('base64')
const timings = { words: ['ok'], wtimes: [0], wdurations: [1] }
const speak = (signal?: AbortSignal) =>
  createApp().request('/api/tts/timed', {
    method: 'POST',
    body: JSON.stringify({ text: 'Hello', voice: 'one' }),
    signal
  })
const listen = (signal?: AbortSignal) =>
  createApp().request('/api/stt?encoding=s16le', {
    method: 'POST',
    body: clip,
    signal
  })

describe('Operator-controlled speech replicas', () => {
  it('allows only a different port on the same local host', () => {
    const local = new Set(['localhost'])
    expect(localBackup('http://localhost:8080/prefix', local, '8081')).toBe('http://localhost:8081/prefix')
    for (const url of [
      'https://remote.test',
      'http://localhost.evil.test',
      'http://u@localhost',
      'file://localhost/tmp',
      'http://localhost/?token=x',
      'https://localhost/#token',
      'https://localhost:8081'
    ]) {
      expect(localBackup(url, local, '8081')).toBeUndefined()
    }
    for (const port of ['', '0', '80', '65536', '20x', 'https://remote.test', '123?x', 'foo:888']) {
      expect(localBackup('http://localhost', local, port)).toBeUndefined()
    }
  })

  it('never copies a hosted microphone upload or follows client-supplied backup URLs', async () => {
    enable()
    vi.stubEnv('APP_STT_URL', 'https://transcriber.example')
    const fetch = vi.fn(async (_url: string) => Response.json({ text: 'ready' }))
    vi.stubGlobal('fetch', fetch)
    const res = await createApp().request('/api/stt?backup=http://example.test', {
      method: 'POST',
      body: new Uint8Array(8)
    })
    expect(res.status).toBe(200)
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://transcriber.example/v1/audio/transcriptions'
    ])
  })

  it('sends the same complete samples with redirects disabled and ignores partial motion commands', async () => {
    enable()
    const fetch = vi.fn(async (url: string, _init: RequestInit) =>
      Response.json(url.includes(':8111/') ? { text: 'Follow', final: false } : { text: 'Follow the tape.' })
    )
    vi.stubGlobal('fetch', fetch)
    const res = await listen()
    expect(await res.json()).toEqual({ text: 'Follow the tape.', upstream: 'whisper' })
    expect(fetch).toHaveBeenCalledTimes(2)
    for (const [, init] of fetch.mock.calls) {
      expect(init).toMatchObject({ redirect: 'error', credentials: 'omit' })
      const wav = await ((init.body as FormData).get('file') as Blob).arrayBuffer()
      expect(new Uint8Array(wav, 44)).toEqual(clip)
    }
  })

  it('starts no work after cancellation or for an incomplete recording', async () => {
    enable()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await listen(AbortSignal.abort())
    await speak(AbortSignal.abort())
    const bad = await createApp().request('/api/stt', { method: 'POST', body: new Uint8Array(3) })
    expect(bad.status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('terminates recognition at disconnect even if neither decoder answers', async () => {
    enable()
    const signals: AbortSignal[] = []
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
      signals.push(init.signal!)
      return new Promise(() => {})
    })
    const ctrl = new AbortController()
    const result = listen(ctrl.signal)
    await vi.waitFor(() => expect(signals).toHaveLength(2))
    ctrl.abort()
    expect((await result).ok).toBe(false)
    expect(signals.every((signal) => signal.aborted)).toBe(true)
  })

  it.each([
    { audio: 'invalid' },
    { audio: Buffer.from(pcmToWav(new ArrayBuffer(6), 24000, 's16le')).toString('base64') },
    { audio, timings: { ...timings, wtimes: [] } }
  ])('returns the complete backup phrase and its own mouth timings %#', async (bad) => {
    enable()
    const fetch = vi.fn(async (url: string, _init: RequestInit) =>
      Response.json(url.includes(':8113/') ? bad : { audio, timings })
    )
    vi.stubGlobal('fetch', fetch)
    const res = await speak()
    expect(await res.json()).toEqual({ audio, timings, contentType: 'audio/wav' })
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'http://127.0.0.1:8113/v1/synthesize',
      'http://127.0.0.1:8114/v1/synthesize'
    ])
    for (const [, init] of fetch.mock.calls) {
      expect(init).toMatchObject({ redirect: 'error', credentials: 'omit' })
      expect(JSON.parse(String(init.body))).toMatchObject({ input: 'Hello', voice: 'one' })
    }
  })

  it('does not synthesize a quick first phrase twice', async () => {
    enable()
    const fetch = vi.fn(async () => Response.json({ audio, timings }))
    vi.stubGlobal('fetch', fetch)
    expect((await speak()).ok).toBe(true)
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('only explicitly enabled warmups use the replicas, with synthetic samples and fixed text', async () => {
    enable()
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(null))
    vi.stubGlobal('fetch', fetch)
    const cfg = resolveConfig()
    await Promise.all([warmTimedSpeech(cfg), warmLocalAsr(cfg)])
    expect(fetch).not.toHaveBeenCalled()
    vi.stubEnv('APP_WARM_LOCAL_ASR', 'true')
    vi.stubEnv('APP_WARM_TIMED_SPEECH', 'true')
    await Promise.all([warmTimedSpeech(cfg), warmLocalAsr(cfg)])
    expect(fetch.mock.calls.map(([url]) => new URL(url).port).sort()).toEqual([
      '8111',
      '8112',
      '8113',
      '8114'
    ])
    for (const [, init] of fetch.mock.calls) {
      if (typeof init.body === 'string') expect(JSON.parse(init.body).input).toBe('Ready.')
      else {
        const audio = await ((init.body as FormData).get('file') as Blob).arrayBuffer()
        expect(new Uint8Array(audio, 44).every((sample) => sample === 0)).toBe(true)
      }
    }
  })
})
