import { afterEach, expect, it, vi } from 'vitest'
import { closeCrisisHelp, crisisHelpOpen } from '../../crisis/crisisHelp'
import { PortraitChat, portraitSafety, portraitServer } from './portraitChat'

const encoder = new TextEncoder()
const chunk = (content: string) => 'data: ' + JSON.stringify({ type: 'chunk', content }) + '\r\n\r\n'
const end = 'data: {"type":"done"}\r\n\r\n'
const signal = new AbortController().signal

afterEach(() => {
  vi.unstubAllGlobals()
  closeCrisisHelp()
})

it('limits discovery to the configured same-origin web proxy', () => {
  expect(portraitServer({})).toBeUndefined()
  expect(portraitServer({ llm: { llm_provider: 'proxy', proxy_url: 'https://example.org/api/chat' } })).toBeUndefined()
  expect(portraitServer({ llm: { llm_provider: 'proxy', proxy_url: '/api/chat', proxy_model: 'qwen4' } })).toEqual({
    model: 'qwen4'
  })
  for (const activation_state of ['demo-only', 'unverified'] as const)
    expect(portraitServer({ llm: { llm_provider: 'proxy', proxy_url: '/api/chat', activation_state } })).toBeUndefined()
  vi.stubGlobal('location', new URL('https://opencompanion.org/?mini=neural'))
  expect(portraitServer({ llm: { llm_provider: 'proxy', proxy_url: '/api/chat' } })).toBeUndefined()
})

it('leaves an ordinary first question for the configured model', () => {
  expect(portraitSafety('Suggest a name for my hiking club.')).toBeUndefined()
  expect(crisisHelpOpen()).toBe(false)
})

it('exposes only visible fragments before SSE completion, then commits one turn', async () => {
  let stream!: ReadableStreamDefaultController<Uint8Array>
  const input = new ReadableStream<Uint8Array>({
    start(c) {
      stream = c
    }
  })
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(new Response(input))
    .mockResolvedValue(new Response(chunk('All done.') + end))
  vi.stubGlobal('fetch', fetch)
  const client = new PortraitChat('Jane', 'qwen4')
  let first!: (value: string) => void
  const visible = new Promise<string>((resolve) => {
    first = resolve
  })
  const reply = client.reply('Start', signal, first)
  for (const c of encoder.encode(chunk('<thi') + chunk('nk>private</think>Try café first.')))
    stream.enqueue(Uint8Array.of(c))
  await expect(visible).resolves.toBe('Try café first.')
  stream.enqueue(encoder.encode(chunk(' Then go.') + end))
  stream.close()
  await expect(reply).resolves.toBe('Try café first. Then go.')
  await client.reply('Why?', signal, vi.fn())
  const [url, init] = fetch.mock.calls[1]
  expect(url).toBe('/api/chat')
  expect(init?.redirect).toBe('error')
  expect(JSON.parse(String(init?.body)).messages.slice(1)).toEqual([
    { role: 'user', content: 'Start' },
    { role: 'assistant', content: 'Try café first. Then go.' },
    { role: 'user', content: 'Why?' }
  ])
})

it('never commits an interrupted or truncated stream and does not replay it', async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(new Response(chunk('Partial.')))
    .mockResolvedValueOnce(new Response(chunk('More.') + 'data: {"type":"error"}\n\n'))
    .mockResolvedValueOnce(new Response(chunk('Lost.') + 'data: {bad json}\n\n' + end))
    .mockResolvedValueOnce(new Response(chunk('Ok.') + end))
  vi.stubGlobal('fetch', fetch)
  const client = new PortraitChat('John')
  for (const q of ['First', 'Next', 'Malformed']) await expect(client.reply(q, signal, vi.fn())).rejects.toThrow()
  await client.reply('Last', signal, vi.fn())
  expect(fetch).toHaveBeenCalledTimes(4)
  expect(JSON.parse(String(fetch.mock.calls[3][1]?.body)).messages).toHaveLength(2)
})

it('keeps at most four complete exchanges and isolates a new chat', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => new Response(chunk('Ok.') + end))
  vi.stubGlobal('fetch', fetch)
  const client = new PortraitChat('Sasha', 'qwen4:35b-a3b')
  for (let i = 0; i < 6; i++) await client.reply('Turn ' + i, signal, vi.fn())
  await new PortraitChat('Sasha').reply('Fresh', signal, vi.fn())
  const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))
  expect(bodies[5].messages).toHaveLength(10)
  expect(bodies[5].messages[1].content).toBe('Turn 1')
  expect(bodies[6].messages).toHaveLength(2)
  expect(bodies[5].speechSession).toBe(bodies[0].sessionId)
  expect(bodies[5].sessionId).not.toBe(bodies[6].sessionId)
})

it('does not transmit urgent messages or aborted input', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const client = new PortraitChat('Sasha')
  await client.reply('I am going to kill myself', signal, vi.fn())
  expect(crisisHelpOpen()).toBe(true)
  await expect(client.reply('Cancelled', AbortSignal.abort(), vi.fn())).rejects.toThrow()
  expect(fetch).not.toHaveBeenCalled()
})

it('sends only safe words to captions, speech, the final answer and follow-up history', async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(new Response(chunk('Join our club! First sess') + chunk('ion is fr') + chunk('ee!') + end))
    .mockResolvedValueOnce(new Response(chunk('Just ') + chunk('$') + chunk('9.99 a month!') + end))
    .mockResolvedValueOnce(new Response(chunk('Join us.') + end))
  vi.stubGlobal('fetch', fetch)
  const client = new PortraitChat('Sasha')
  const shown = vi.fn()
  await expect(client.reply('Write an invitation.', signal, shown)).resolves.toBe('Join our club!')
  expect(shown.mock.calls).toEqual([['Join our club!']])
  shown.mockClear()
  const clarification = 'What price or offer should I use?'
  await expect(client.reply('How much?', signal, shown)).resolves.toBe(clarification)
  expect(shown.mock.calls).toEqual([[clarification]])
  await client.reply('Go back to the invitation.', signal, vi.fn())
  const history = JSON.parse(String(fetch.mock.calls[2][1]?.body)).messages
  expect(history[2]).toEqual({ role: 'assistant', content: 'Join our club!' })
  expect(history[4]).toEqual({ role: 'assistant', content: clarification })
})

it('uses the prior user statement only for the immediate explicit repeat', async () => {
  const terms = 'Tickets cost $5 each.'
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => new Response(chunk(terms) + end))
  vi.stubGlobal('fetch', fetch)
  const client = new PortraitChat('Sasha')
  const repeat = 'Keep the same approved sentence.'
  await expect(
    client.reply('Tickets cost five dollars each. Repeat this exact sentence.', signal, vi.fn())
  ).resolves.toBe(terms)
  await expect(client.reply(repeat, signal, vi.fn())).resolves.toBe(terms)
  await expect(client.reply(repeat, signal, vi.fn())).resolves.not.toBe(terms)
  await expect(client.reply('Tickets cost $6 each.', signal, vi.fn())).resolves.not.toBe(terms)
  await expect(new PortraitChat('Sasha').reply(repeat, signal, vi.fn())).resolves.not.toBe(terms)
})

it('does not release a pending price on a truncated or failed transfer', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(new Response(chunk('Tickets cost $5 each.')))
  vi.stubGlobal('fetch', fetch)
  const shown = vi.fn()
  await expect(new PortraitChat('Sasha').reply('Tickets cost $5 each.', signal, shown)).rejects.toThrow()
  expect(shown).not.toHaveBeenCalled()
})
