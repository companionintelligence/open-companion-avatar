import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chatRoutes } from '../src/routes/chat.js'

const model = 'ci-avatar-selective-35b-a3b'
const session = '4ed79053-12af-417d-a69a-04ff81bf58a2'
const ticket = 'a'.repeat(64)
const system = { role: 'system', content: 'Give a short spoken answer.' }
const user = { role: 'user', content: 'How tall is a giraffe?' }
const start = { action: 'start', session }
const commit = { action: 'commit', session, ticket }
const cancel = { action: 'cancel', session, ticket }
const endpoint = 'https://hub.example/api/inference/pool/v1'
const post = (voice: unknown, messages: unknown[], extra = {}) => chatRoutes.request('/chat', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ model, messages, voice, ...extra })
})

describe('selective speech broker', () => {
  const upstream = vi.fn<typeof fetch>()
  beforeEach(() => {
    vi.stubEnv('APP_UPSTREAM', 'openai')
    vi.stubEnv('APP_OPENAI_URL', endpoint)
    vi.stubEnv('APP_OPENAI_API_KEY', 'server-only')
    vi.stubEnv('APP_OPENAI_MODEL', model)
    vi.stubGlobal('fetch', upstream)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    upstream.mockReset()
  })

  it('forwards the same session and omits the visitor until commit, normalizing SSE', async () => {
    upstream.mockResolvedValueOnce(Response.json({ model, ci_voice: { status: 'listening', ticket }, debug: 'private' }))
    const pending = await post(start, [system])
    expect(await pending.json()).toEqual({ ticket })
    expect(pending.headers.get('cache-control')).toEqual('no-store')
    upstream.mockResolvedValueOnce(new Response('data: {"choices":[{"delta":{"content":"Tall."}}]}\n\ndata: [DONE]\n\n'))
    const answer = await (await post(commit, [system, user])).text()
    expect(answer).toContain('"content":"Tall."')
    expect(answer).toContain('"type":"done"')
    expect(answer).not.toContain(ticket)
    for (const [url, init] of upstream.mock.calls) {
      expect(url).toBe(endpoint + '/chat/completions')
      expect(init?.redirect).toBe('error')
      const headers = new Headers(init?.headers)
      expect(headers.get('Authorization')).toBe('Bearer server-only')
      expect(headers.get('X-Hub-Pool-Session')).toBe(session)
    }
    const bodies = upstream.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))
    expect(bodies[0]).toEqual({ model, messages: [system], ci_voice: { action: 'start' }, temperature: 0, max_tokens: 100 })
    expect(bodies[1]).toMatchObject({ model, messages: [system, user], ci_voice: { action: 'commit', ticket }, stream: true, max_tokens: 100 })
  })

  it('allows an empty cancel only with a valid capability', async () => {
    upstream.mockResolvedValueOnce(Response.json({ model, ci_voice: { status: 'cancelled' } }))
    expect(await (await post(cancel, [])).json()).toEqual({ cancelled: true })
    expect(JSON.parse(String(upstream.mock.calls[0][1]?.body)).messages).toEqual([])
  })

  it('rejects malformed turns and Memory combinations before dispatch', async () => {
    for (const response of await Promise.all([
      post(start, [user]), post(start, [system, user]), post(start, [system], { model: 'other' }),
      post(commit, [system]), post(cancel, [system]), post({ ...commit, ticket: 'bad' }, [system, user]),
      post({ ...start, session: 'bad' }, [system]), post(start, [system], { memory: { save: true } }),
      post(start, [{ ...system, audio: 'never-forward' }])
    ])) expect(response.status).toBe(400)
    expect(upstream).not.toHaveBeenCalled()
  })

  it.each(['https://api.example/v1', 'http://remote/api/inference/pool/v1', 'https://user:pass@hub.example/api/inference/pool/v1'])('rejects unsupported upstream %s', async (url) => {
    vi.stubEnv('APP_OPENAI_URL', url)
    expect((await post(start, [system])).status).toBe(400)
    expect(upstream).not.toHaveBeenCalled()
  })

  it('keeps upstream errors private and makes no retry', async () => {
    upstream.mockResolvedValueOnce(new Response('internal details', { status: 409 }))
    const response = await post(start, [system])
    expect(response.status).toBe(503)
    expect(await response.text()).not.toContain('internal details')
    expect(upstream).toHaveBeenCalledTimes(1)
  })
})

describe('Qwen4 load-only requests', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('requires explicit opt-in and uses the same pool session at generation', async () => {
    const model = 'qwen4:35b-a3b'
    const hint = { action: 'load', session }
    vi.stubEnv('APP_UPSTREAM', 'openai')
    vi.stubEnv('APP_OPENAI_URL', endpoint)
    vi.stubEnv('APP_OPENAI_API_KEY', 'server-only')
    vi.stubEnv('APP_OPENAI_MODEL', model)
    vi.stubEnv('APP_SPEECH_LOAD', '0')
    const send = vi.fn().mockResolvedValueOnce(Response.json({ model, done: true, done_reason: 'load', message: { content: '' } }))
      .mockResolvedValueOnce(new Response('data: [DONE]\n\n'))
    vi.stubGlobal('fetch', send)
    expect((await post(hint, [], { model })).status).toBe(400)
    vi.stubEnv('APP_SPEECH_LOAD', '1')
    expect((await post(hint, [user], { model })).status).toBe(400)
    expect(send).not.toHaveBeenCalled()
    expect(await (await post(hint, [], { model })).json()).toEqual({ loaded: true })
    await (await post(undefined, [system, user], { model, speechSession: session })).text()
    expect(send.mock.calls[0][0]).toBe('https://hub.example/api/inference/pool/api/chat')
    expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({ model, messages: [], stream: false })
    expect(send.mock.calls[1][0]).toBe(endpoint + '/chat/completions')
    for (const [, init] of send.mock.calls) expect(init.headers['X-Hub-Pool-Session']).toBe(session)
  })
})
