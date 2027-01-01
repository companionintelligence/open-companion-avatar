import { afterEach, describe, expect, it, vi } from 'vitest'

import { resolveConfig } from '../src/config.js'
import { createCiServerAdapter, probeMemory } from '../src/upstreams/ciServer.js'
import { selectUpstream } from '../src/upstreams/index.js'

const grant = { key:'k', recall:true, save:true }
const cfg = () =>
  resolveConfig({
    APP_UPSTREAM: 'ci-server',
    APP_CISERVER_URL: 'http://ci-server:3000',
    APP_CI_SERVER_API_KEY: 'k',
    APP_OLLAMA_URL: 'http://ollama:11434'
  })

const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } })

/** One NDJSON chunk, as the Ollama generation upstream streams. */
const ollamaStream = (text: string) =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(JSON.stringify({ message: { content: text }, done: false }) + '\n'))
        c.enqueue(new TextEncoder().encode(JSON.stringify({ message: { content: '' }, done: true }) + '\n'))
        c.close()
      }
    }),
    { status: 200 }
  )

async function drain(adapter: ReturnType<typeof createCiServerAdapter>, signal = new AbortController().signal) {
  const events = []
  for await (const e of adapter.chat({ sessionId:'chat-1',turnId:crypto.randomUUID(),messages: [{ role: 'user', content: 'where is my cup' }] }, signal)) {
    events.push(e)
  }
  return events
}


afterEach(() => vi.restoreAllMocks())

describe('ci-server memory adapter', () => {
  it('recalls context, augments the prompt, and streams the generated reply', async () => {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(String(url))
        if (String(url).endsWith('/memory/context')) return json({ block: 'The user is Liam.' })
        if (String(url).endsWith('/memory/recall')) return json({ block: 'Cup: on the desk.', resultCount: 1 })
        if (String(url).endsWith('/memory/turn')) return json({ created: 2 })
        return ollamaStream('On your desk.')
      })
    )

    const events = await drain(createCiServerAdapter(cfg(),grant))
    expect(events.some((e) => e.type === 'chunk' && e.content.includes('On your desk'))).toBe(true)
    expect(calls.some((u) => u.endsWith('/memory/context'))).toBe(true)
    expect(calls.some((u) => u.endsWith('/memory/recall'))).toBe(true)
    expect(calls.some((u) => u.endsWith('/memory/turn'))).toBe(true)
  })

  it.each(['ci-avatar-selective-35b-a3b', 'other'])('keeps recalled context and instructions for %s', async (model) => {
    let sent: { role: string; content: string }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/memory/context')) return json({ block: 'PROFILE' })
      if (String(url).endsWith('/memory/recall')) return json({ block: 'RECALLED' })
      sent = JSON.parse(String(init?.body)).messages
      return new Response('data: [DONE]\n\n')
    }))
    const adapter = selectUpstream({ ...cfg(), upstream: 'openai', openaiModel: model },
      { ...grant, save: false })
    const messages = [{ role: 'system' as const, content: 'Answer aloud.' },
      { role: 'user' as const, content: 'Where is my cup?' }]
    const events = []
    for await (const e of adapter.chat({ messages, model }, new AbortController().signal)) events.push(e)
    expect(events).toEqual([{ type: 'done' }])
    expect(sent[0].content).toContain('PROFILE')
    expect(sent[0].content).toContain('RECALLED')
    expect(sent.map(m => m.role)).toEqual(model === 'other' ? ['system', 'system', 'user'] : ['system', 'user'])
    expect(sent.at(-2)?.content.endsWith('Answer aloud.')).toBe(true)
    expect(sent.at(-1)).toEqual(messages[1])
    expect(messages[0].content).toBe('Answer aloud.')
  })

  it('injects both memory blocks ahead of the conversation', async () => {
    let generationBody = ''
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url).endsWith('/memory/context')) return json({ block: 'PROFILE' })
        if (String(url).endsWith('/memory/recall')) return json({ block: 'RECALLED' })
        if (String(url).endsWith('/memory/turn')) return json({})
        generationBody = String(init?.body ?? '')
        return ollamaStream('ok')
      })
    )
    await drain(createCiServerAdapter(cfg(),grant))
    expect(generationBody).toContain('PROFILE')
    expect(generationBody).toContain('RECALLED')
  })

  it('still answers when memory is unreachable', async () => {
    // Memory is an ENHANCEMENT. A companion that answers without its notes beats
    // one that refuses to answer because the notes are down.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/memory/')) throw new Error('ECONNREFUSED')
        return ollamaStream('I can still talk.')
      })
    )
    const events = await drain(createCiServerAdapter(cfg(),grant))
    expect(events.some((e) => e.type === 'chunk' && e.content.includes('still talk'))).toBe(true)
  })

  it('tolerates a memory endpoint returning an error status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/memory/')) return json({ error: 'nope' }, 500)
        return ollamaStream('fine')
      })
    )
    expect((await drain(createCiServerAdapter(cfg(),grant))).some((e) => e.type === 'chunk')).toBe(true)
  })

  it('re-checks the profile for each request and never retains a revoked context', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).endsWith('/memory/context')) return json({ block: 'PROFILE' })
      if (String(url).includes('/memory/')) return json({ block: '' })
      return ollamaStream('ok')
    })
    vi.stubGlobal('fetch', fetchMock)
    const adapter = createCiServerAdapter(cfg(),grant)
    await drain(adapter)
    await drain(adapter)
    const contextCalls = fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/memory/context'))
    expect(contextCalls).toHaveLength(2)
  })

  it('does not persist a barged-in turn', async () => {
    // Persisting half a sentence would teach the companion things it never said.
    const controller = new AbortController()
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes('/memory/')) return json({ block: '' })
      controller.abort()
      return ollamaStream('interrupted')
    })
    vi.stubGlobal('fetch', fetchMock)
    await drain(createCiServerAdapter(cfg(),grant), controller.signal).catch(() => undefined)
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/memory/turn'))).toBe(false)
  })

  it('reports chat health from the generator, not from Memory', async () => {
    // Memory being down must not read as chat being down: the web app refuses to chat when `reachable` is false.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('ollama')) return json({ models: [] })
        throw new Error('ECONNREFUSED')
      })
    )
    expect(await createCiServerAdapter(cfg(),grant).health()).toMatchObject({ ok: true })
  })

  it('saves the turn under the conversation id the browser sent', async () => {
    let saved: Record<string, unknown> = {}
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url).endsWith('/memory/turn')) saved = JSON.parse(String(init?.body))
        if (String(url).includes('/memory/')) return json({ block: '' })
        return ollamaStream('ok')
      })
    )
    const adapter = createCiServerAdapter(cfg(),grant)
    for await (const _ of adapter.chat(
      { messages: [{ role: 'user', content: 'hi' }], sessionId: 'c0ffee',turnId: 'line-1' },
      new AbortController().signal
    )) {
      void _
    }
    await vi.waitFor(() => expect(saved).toMatchObject({ sessionId: 'c0ffee', platform: 'spatial-companion' }))
  })
})

describe('saved lines', () => {
  it('each carry their own id, so a line said again is not taken for the old one', async () => {
    const ids: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url).endsWith('/memory/turn')) {
          ids.push(...JSON.parse(String(init?.body)).messages.map((m: { messageId: string }) => m.messageId))
        }
        if (String(url).includes('/memory/')) return json({ block: '' })
        return ollamaStream('ok')
      })
    )
    const adapter = createCiServerAdapter(cfg(),grant)
    await drain(adapter)
    await drain(adapter)
    await vi.waitFor(() => expect(ids).toHaveLength(4))
    expect(new Set(ids).size).toBe(4)
    for (const id of ids) expect(id).toMatch(/^[0-9a-f-]{36}-(user|assistant)$/)
  })
})

describe('where memory is used', () => {
  const env = { APP_OLLAMA_URL: 'http://ollama:11434', APP_OPENAI_API_KEY: 'sk' }

  it.each(['ollama', 'openai'])('wraps APP_UPSTREAM=%s only with a personal grant', (upstream) => {
    const memoryOn = resolveConfig({ ...env, APP_UPSTREAM: upstream, APP_CISERVER_URL: 'http://ci-memory:8642/api' })
    expect(selectUpstream(memoryOn).name).toBe(upstream)
    expect(selectUpstream(memoryOn,grant).name).toBe('ci-server')
  })

  it.each([undefined, '', '  '])('is off when APP_CISERVER_URL is %j', (url) => {
    const memoryOff = resolveConfig({ ...env, APP_CISERVER_URL: url })
    expect(memoryOff.ciServerUrl).toBe('')
    expect(selectUpstream(memoryOff).name).toBe('ollama')
  })
})

describe('a failed memory call', () => {
  const failing = (route: string, respond: () => Response | Promise<Response>) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).endsWith(route)) return respond()
        if (String(url).includes('/memory/')) return json({ block: '' })
        return ollamaStream('SECRET REPLY')
      })
    )

  const warnings = () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    return () => warn.mock.calls.map((call) => call.join(' '))
  }

  it('is logged with its route and status, and nothing that was said', async () => {
    const logged = warnings()
    failing('/memory/turn', () => json({ message: 'where is my cup' }, 403))
    await drain(createCiServerAdapter(cfg(),grant))
    await vi.waitFor(() => expect(logged()).toHaveLength(1))
    expect(logged()[0]).toBe(
      '[proxy] memory: POST /memory/turn answered 403 (the key needs the memory scope, and write access to save)'
    )
    expect(logged()[0]).not.toMatch(/cup|SECRET/)
  })

  it('names the gateway mistake when a web page comes back', async () => {
    const logged = warnings()
    failing('/memory/recall', () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }))
    await drain(createCiServerAdapter(cfg(),grant))
    expect(logged()).toEqual([
      '[proxy] memory: POST /memory/recall answered 200 with text/html, not JSON (behind a Memory gateway, APP_CISERVER_URL ends in /api)'
    ])
  })

  it('keeps the key and a URL password out of the line when the request itself throws', async () => {
    const logged = warnings()
    failing('/memory/context', () => {
      throw new TypeError('Headers.append: "k" is an invalid header value for http://owner:hunter2@ci-server:3000/')
    })
    await drain(createCiServerAdapter(cfg(),grant))
    expect(logged()).toHaveLength(1)
    expect(logged()[0]).toContain('GET /memory/context failed: Headers.append: "<key>"')
    expect(logged()[0]).not.toMatch(/hunter2|"k"/)
  })

  it('is not logged when the visitor hung up', async () => {
    const logged = warnings()
    const controller = new AbortController()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/memory/')) {
          controller.abort()
          throw new DOMException('This operation was aborted', 'AbortError')
        }
        return ollamaStream('ok')
      })
    )
    await drain(createCiServerAdapter(cfg(),grant), controller.signal).catch(() => undefined)
    expect(logged()).toEqual([])
  })
})

describe('probeMemory', () => {
  const answers = (health: () => Response, key: () => Response) =>
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).endsWith('/health') ? health() : key())))
  const healthy = () => json({ status: 'ok' })
  const status = (code: number) => () => new Response(null, { status: code })

  it('passes when Memory answers and accepts the key', async () => {
    answers(healthy, status(204))
    expect(await probeMemory(cfg(),'k')).toEqual({ ok: true, detail: 'Memory answered and accepted the key' })
  })

  it('fails on the web page a gateway serves outside /api', async () => {
    answers(() => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }), status(204))
    const probe = await probeMemory(cfg(),'k')
    expect(probe.ok).toBe(false)
    expect(probe.detail).toContain('ends in /api')
  })

  it('fails when Memory refuses the key', async () => {
    answers(healthy, status(401))
    expect(await probeMemory(cfg(),'k')).toMatchObject({ ok: false, detail: expect.stringContaining('401') })
  })

  it('passes a Memory that has no key check', async () => {
    answers(healthy, status(404))
    expect(await probeMemory(cfg(),'k')).toMatchObject({ ok: true })
  })

  it('reports API availability only without a personal key', async () => {
    answers(healthy, status(204))
    const noKey = resolveConfig({ APP_CISERVER_URL: 'http://ci-server:3000' })
    expect(await probeMemory(noKey)).toEqual({ ok: true, detail:'Memory answered. Chat access requires a personal key.' })
  })

  it('fails, without throwing, when Memory is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('fetch failed'))))
    expect(await probeMemory(cfg(),'k')).toEqual({ ok: false, detail: 'Memory unreachable: fetch failed' })
  })
})
