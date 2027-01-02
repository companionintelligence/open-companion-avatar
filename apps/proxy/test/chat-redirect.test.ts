import { once } from 'node:events'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { resolveConfig } from '../src/config.js'
import { selectGeneration } from '../src/upstreams/index.js'
import type { ChatEvent } from '../src/upstreams/types.js'

async function listen(server: Server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + (server.address() as AddressInfo).port
}

// Use real fetch redirect handling between two throwaway loopback origins.
// The destination counts requests only. It never reads the conversation.
let origin: string
let destination: string
let forwarded = 0
const other = createServer((_req, res) => {
  forwarded++
  res.writeHead(403).end()
})
const configured = createServer((req, res) => {
  const [, mode, ...path] = req.url!.split('/')
  if (mode === '307' || mode === '308') return res.writeHead(Number(mode), { Location: destination }).end()
  if (req.method !== 'POST') return res.writeHead(405).end()
  if (path.join('/') === 'api/chat') return res.end('{"message":{"content":"hello"},"done":true}\n')
  if (path.join('/') === 'v1/chat/completions') {
    return res.end('data: {"choices":[{"delta":{"content":"hello"}}]}\n\ndata: [DONE]\n\n')
  }
  res.writeHead(404).end()
})

beforeAll(async () => {
  destination = await listen(other)
  origin = await listen(configured)
})
afterAll(async () => {
  await Promise.all([configured, other].map(server => {
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    return closed
  }))
})

describe.each(['ollama', 'openai', 'aiavatarkit'])('%s server chat', upstream => {
  async function chat(mode: string) {
    const url = origin + '/' + mode
    const adapter = selectGeneration(resolveConfig({
      APP_UPSTREAM: upstream,
      APP_OPENAI_API_KEY: 'fixture-only',
      APP_OPENAI_URL: url + '/v1/',
      APP_AIAVATARKIT_URL: url + '/v1/',
      APP_OLLAMA_URL: url + '/'
    }))
    const events: ChatEvent[] = []
    const input = { messages: [{ role: 'user' as const, content: 'fixture question' }] }
    for await (const event of adapter.chat(input, AbortSignal.timeout(3000))) events.push(event)
    return events
  }

  it.each(['307', '308'])('does not forward a conversation on HTTP %s', async code => {
    const before = forwarded
    expect(await chat(code)).toEqual([{ type: 'error', message: expect.any(String) }])
    expect(forwarded).toBe(before)
  })

  it('still streams from the configured endpoint', async () => {
    expect(await chat('direct')).toEqual([{ type: 'chunk', content: 'hello' }, { type: 'done' }])
  })
})
