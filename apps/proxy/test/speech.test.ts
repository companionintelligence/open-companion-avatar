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
    vi.stubEnv('APP_SELECTIVE_MAX_TOKENS', undefined)
    vi.stubEnv('APP_SELECTIVE_HISTORY', undefined)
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
    expect(bodies[0]).toEqual({ model, messages: [system], ci_voice: { action: 'start' }, temperature: 0, max_tokens: 128 })
    expect(bodies[1]).toMatchObject({ model, messages: [system, user], ci_voice: { action: 'commit', ticket }, stream: true, max_tokens: 128 })
  })

  it.each([['192', 192], ['256', 256], ['257', 128]])('binds %s to a supported response budget', async (limit, expected) => {
    vi.stubEnv('APP_SELECTIVE_MAX_TOKENS', limit)
    upstream.mockResolvedValueOnce(Response.json({ model, ci_voice: { status: 'listening', ticket } }))
    await (await post(start, [system])).json()
    for (const request of [commit, undefined]) {
      upstream.mockResolvedValueOnce(new Response('data: [DONE]\n\n'))
      await (await post(request, [system, user])).text()
    }
    expect(upstream.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).max_tokens))
      .toEqual([expected, expected, expected])
  })

  it('uses the same response limit for follow-ups without reusing the first voice ticket', async () => {
    const messages = [system, user, { role: 'assistant', content: 'About five metres.' },
      { role: 'user', content: 'What about a calf?' }]
    upstream.mockResolvedValueOnce(new Response('data: [DONE]\n\n'))
    await (await post(undefined, messages)).text()
    const body = JSON.parse(String(upstream.mock.calls[0][1]?.body))
    expect(body).toMatchObject({ messages, model, stream: true, max_tokens: 128 })
    expect(body).not.toHaveProperty('ci_voice')
    expect(upstream.mock.calls).toHaveLength(1)
  })

  it('leaves the generation limit of other models alone', async () => {
    upstream.mockResolvedValueOnce(new Response('data: [DONE]\n\n'))
    await (await post(undefined, [system, user], { model: 'another' })).text()
    expect(JSON.parse(String(upstream.mock.calls[0][1]?.body))).not.toHaveProperty('max_tokens')
  })

  it('uses the configured selective model when the chat body omits the model', async () => {
    upstream.mockResolvedValueOnce(new Response('data: [DONE]\n\n'))
    await (await post(undefined, [system, user], { model: undefined })).text()
    expect(JSON.parse(String(upstream.mock.calls[0][1]?.body))).toMatchObject({ model, max_tokens: 128 })
  })

  it('does not opt in just because a caller requested the selective alias', async () => {
    vi.stubEnv('APP_OPENAI_MODEL', 'unrelated')
    upstream.mockResolvedValueOnce(new Response('data: [DONE]\n\n'))
    await (await post(undefined, [system, user])).text()
    expect(JSON.parse(String(upstream.mock.calls[0][1]?.body))).not.toHaveProperty('max_tokens')
  })

  it('still flags a length stop as incomplete', async () => {
    upstream.mockResolvedValueOnce(new Response('data: {"choices":[{"finish_reason":"length"}]}\n\ndata: [DONE]\n\n'))
    const answer = await (await post(commit, [system, user])).text()
    expect(answer).toContain('"type":"error"')
    expect(answer).not.toContain('"type":"done"')
  })

  it('requires explicit support for complete alternating follow-ups and rejects larger windows', async () => {
    const pair = [user, { role: 'assistant', content: 'About five metres.' }]
    const prior = [system, ...Array(8).fill(pair).flat()]
    expect((await post(start, prior)).status).toBe(400)
    expect((await post(commit, [...prior, user])).status).toBe(400)
    vi.stubEnv('APP_SELECTIVE_HISTORY', 'true')
    for (const rows of [[...prior, ...pair], [system, user, user], [system, ...pair.slice().reverse()], [system, user, null]]) {
      expect((await post(start, rows)).status).toBe(400)
      expect((await post(commit, [...rows, user])).status).toBe(400)
    }
    expect(upstream).not.toHaveBeenCalled()
    upstream.mockResolvedValueOnce(Response.json({ model, ci_voice: { status: 'listening', ticket } }))
    expect(await (await post(start, prior)).json()).toEqual({ ticket })
    upstream.mockResolvedValueOnce(new Response('data: [DONE]\n\n'))
    await (await post(commit, [...prior, user])).text()
    for (const [i, rows] of [prior, [...prior, user]].entries()) {
      const init = upstream.mock.calls[i][1]
      expect(new Headers(init?.headers).get('X-Hub-Pool-Session')).toBe(session)
      expect(JSON.parse(String(init?.body))).toMatchObject({ messages: rows, ci_voice: { action: i ? 'commit' : 'start' } })
    }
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

  it('only exposes the fixed busy code when the Hub refuses a speech start', async () => {
    const error = { code: 'voice_slot_busy', message: 'private', ticket, session }
    upstream.mockResolvedValueOnce(Response.json({ error, debug: 'private' }, {
      status: 409, headers: { 'X-Worker': 'internal' }
    }))
    const response = await post(start, [system])
    expect(response.status).toBe(409)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.has('X-Worker')).toBe(false)
    expect(await response.json()).toEqual({ error: { code: 'voice_slot_busy' } })
    expect(upstream).toHaveBeenCalledOnce()
  })

  it.each([
    [409, 'other', false],
    [503, 'voice_slot_busy', false],
    [409, 'voice_slot_busy', true]
  ] as const)('keeps unrelated control failures generic (%s, %s, cancel %s)', async (status, code, cancelling) => {
    upstream.mockResolvedValueOnce(Response.json({ error: { code, message: 'private' } }, { status }))
    const response = cancelling ? await post(cancel, []) : await post(start, [system])
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'Voice worker unavailable' })
    expect(upstream).toHaveBeenCalledOnce()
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
