import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/server.js'

const body = { messages: [{ role: 'user', content: 'What changed?' }], sessionId: 'greg-1' }
const invoke = async (key?: string, memory?: object) => {
  const res = await createApp().request('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(key && { 'x-memory-api-key': key }) },
    body: JSON.stringify({ ...body, memory })
  })
  return { status: res.status, text: await res.text() }
}
const generation = () => new Response('{"message":{"content":"Shelf"},"done":true}\n')
describe('chat Memory authorization', () => {
  beforeEach(() => {
    vi.stubEnv('APP_UPSTREAM', 'ollama')
    vi.stubEnv('APP_OLLAMA_URL', 'http://ollama.test')
    vi.stubEnv('APP_CISERVER_URL', 'https://memory.test/api')
    vi.stubEnv('APP_CI_SERVER_API_KEY', 'old-install-key')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('never uses the installed key or a request key without permission', async () => {
    const fetch = vi.fn(async () => generation())
    vi.stubGlobal('fetch', fetch)
    await invoke()
    await invoke('ignored')
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(['http://ollama.test/api/chat', 'http://ollama.test/api/chat'])
    expect(JSON.stringify(fetch.mock.calls)).not.toContain('old-install-key')
  })

  it('requires an individual credential and a stable id for saving', async () => {
    expect((await invoke(undefined, { recall: true })).status).toBe(401)
    expect((await invoke('a', { save: true })).status).toBe(400)
  })

  it('keeps two people separate with the same conversation ID and sends no key to generation', async () => {
    const prompts: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        const key = new Headers(init.headers).get('x-api-key')
        if (url.includes('memory.test')) {
          expect(init.redirect).toBe('error')
          expect(url).not.toContain('turn')
          return Response.json({ block: 'context for ' + key })
        }
        expect(key).toBeNull()
        prompts.push(String(init.body))
        return generation()
      })
    )
    await invoke('a', { recall: true })
    await invoke('b', { recall: true })
    expect(prompts).toHaveLength(2)
    expect(prompts[0]).toContain('context for a')
    expect(prompts[1]).toContain('context for b')
    expect(prompts[1]).not.toContain('context for a')
  })

  it.each([
    ['ollama', '{"message":{"content":"partial"}}\n'],
    ['ollama', '{"message":{"content":"partial"}}\nbroken\n{"done":true}\n'],
    ['ollama', '{"message":{"content":"partial"}}\n{"done":true,"done_reason":"length"}\n'],
    ['openai', 'data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'],
    ['openai', 'data: {"choices":[{"delta":{"content":"partial"}}]}\n\ndata: bad\n\ndata: [DONE]\n\n'],
    ['openai', 'data: {"choices":[{"delta":{"content":"partial"},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n']
  ])('does not save an incomplete %s response (%#)', async (upstream, wire) => {
    vi.stubEnv('APP_UPSTREAM', upstream)
    vi.stubEnv('APP_OPENAI_API_KEY', 'test')
    const saved: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (!url.includes('memory.test')) return new Response(wire)
      saved.push(url)
      return Response.json({ created: 2, skipped: 0 })
    }))
    const result = await invoke('a', { save: true, turnId: 'test123' })
    expect(saved).toEqual([])
    expect(result.text).toContain('"type":"error"')
    expect(result.text).not.toContain('"type":"done"')
  })

  it('acknowledges a duplicate after a lost receipt with exactly the same message IDs', async () => {
    const receipts: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        if (!url.includes('memory.test')) return generation()
        expect(url).toMatch(/\/turn$/)
        receipts.push(String(init.body))
        if (receipts.length === 1) throw new Error('missing receipt')
        return Response.json({ created: 0, skipped: 2 })
      })
    )
    const result = await invoke('a', { save: true, turnId: 'test123' })
    expect(receipts).toHaveLength(2)
    expect(receipts[0]).toBe(receipts[1])
    expect(result.text).toContain('"memorySaved":true')
    expect(result.text).not.toContain('test123')
  })
})
