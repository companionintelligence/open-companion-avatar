import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveConfig } from '../src/config.js'
import { createApp } from '../src/server.js'
import { createPoolPreconnector } from '../src/upstreams/poolPreconnect.js'

const pool = 'https://hub.example.invalid/api/inference/pool'
const cfg = resolveConfig({ APP_UPSTREAM: 'openai', APP_OPENAI_URL: pool + '/v1', APP_OPENAI_API_KEY: 'fixture-only' })
const marker = () => Response.json({ isCiHub: true, poolProtocol: 3 })
const request = () => createApp().request('/api/chat', {
  method: 'POST',
  body: JSON.stringify({ messages: [{ role: 'user', content: 'private' }] }),
  headers: { authorization: 'Bearer browser-fixture', cookie: 'test=fixture' }
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubEnv('APP_PRECONNECT_HUB_POOL', 'true')
  vi.stubEnv('APP_UPSTREAM', 'openai')
  vi.stubEnv('APP_OPENAI_URL', pool + '/v1')
  vi.stubEnv('APP_OPENAI_API_KEY', 'fixture-only')
  vi.stubEnv('APP_CISERVER_URL', '')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('bounded Hub follow-up probes', () => {
  it('runs only after generated content and done, with no inference replay or request details', async () => {
    const fetch = vi.fn(async (url: string, _init: RequestInit) => url === pool + '/identify'
      ? marker()
      : new Response('data: {"choices":[{"delta":{"content":"private reply"}}]}\n\ndata: [DONE]\n\n'))
    vi.stubGlobal('fetch', fetch)
    expect(await (await request()).text()).toContain('"done"')
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(90000)
    expect(fetch).toHaveBeenCalledTimes(9)
    for (const [url, init] of fetch.mock.calls.slice(1)) {
      expect(url).toBe(pool + '/identify')
      expect(init).toEqual({ method: 'GET', credentials: 'omit', redirect: 'error', signal: expect.any(AbortSignal) })
    }
  })

  it.each(['empty', 'failed', 'truncated', 'disabled'])('never arms after %s chat', async kind => {
    if (kind === 'disabled') vi.stubEnv('APP_PRECONNECT_HUB_POOL', undefined)
    const content = kind === 'empty' ? '' : 'data: {"choices":[{"delta":{"content":"hello"}}]}\n\n'
    const fetch = vi.fn(async () => new Response(content + (kind === 'truncated' ? '' : 'data: [DONE]\n\n'), {
      status: kind === 'failed' ? 503 : 200
    }))
    vi.stubGlobal('fetch', fetch)
    await (await request()).text()
    await vi.advanceTimersByTimeAsync(90000)
    expect(fetch).toHaveBeenCalledOnce()
  })

  it.each(['network', 'status', 'invalid', 'missing protocol', 'oversize'])('stops on a %s probe error', async kind => {
    const fetch = vi.fn(async () => {
      if (kind === 'network') throw new Error('no network')
      if (kind === 'status') return new Response('failed', { status: 500 })
      if (kind === 'invalid') return new Response('text')
      if (kind === 'oversize') return Response.json({ isCiHub: true, poolProtocol: 3, pad: ' '.repeat(4096) })
      return Response.json({ isCiHub: true })
    })
    vi.stubGlobal('fetch', fetch)
    const connect = createPoolPreconnector()
    connect.followUp(cfg)
    await vi.advanceTimersByTimeAsync(90000)
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('does not retain multiple schedules, follow a changed endpoint or ignore opt-out', async () => {
    const fetch = vi.fn(async () => marker())
    vi.stubGlobal('fetch', fetch)
    const connect = createPoolPreconnector()
    connect.followUp({ ...cfg, openaiUrl: 'https://other.example.invalid/v1' })
    await vi.advanceTimersByTimeAsync(10000)
    expect(fetch).not.toHaveBeenCalled()
    for (let i = 0; i < 10; i++) connect.followUp(cfg)
    await vi.advanceTimersByTimeAsync(3100)
    expect(fetch).toHaveBeenCalledOnce()
    vi.stubEnv('APP_PRECONNECT_HUB_POOL', 'false')
    await vi.advanceTimersByTimeAsync(90000)
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('a new turn cancels even a pending probe without rescheduling it', async () => {
    const fetch = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_, reject) => {
      init.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    }))
    vi.stubGlobal('fetch', fetch)
    const connect = createPoolPreconnector()
    connect.followUp(cfg)
    await vi.advanceTimersByTimeAsync(3100)
    connect.stop()
    expect(fetch.mock.calls[0][1].signal!.aborted).toBe(true)
    await vi.advanceTimersByTimeAsync(90000)
    expect(fetch).toHaveBeenCalledOnce()
  })
})
