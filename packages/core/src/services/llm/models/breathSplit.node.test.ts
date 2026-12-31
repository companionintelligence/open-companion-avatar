import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LLMResponse } from '../llmTypes'
import { createBreathSplitter, hostedBreaths } from './breathSplit'
import { llmCloud } from './llmCloud'
import { llmOllama } from './llmOllama'
import { llmProxy } from './llmProxy'

// Canned Ollama stream for the next call, read by the client stub below. Same stub approach
// as llmInterrupt.node.test.ts.
const ollamaStream = vi.hoisted(() => ({ chunks: [] as Array<{ message: { content: string }; done: boolean }> }))

vi.mock('ollama/browser', () => ({
  Ollama: class {
    async chat() {
      const chunks = ollamaStream.chunks
      return (async function* () {
        for (const chunk of chunks) yield chunk
      })()
    }
  }
}))

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const streamOllama = async (fragments: string[]): Promise<LLMResponse[]> => {
  ollamaStream.chunks = [
    ...fragments.map((content) => ({ message: { content }, done: false })),
    { message: { content: '' }, done: true }
  ]
  const responseCallback = vi.fn()

  await llmOllama({
    userMessage: 'hi',
    interrupt: 100,
    messages: [],
    latestInterrupt: () => 100,
    llmUrl: 'http://localhost:11434',
    responseCallback
  })

  return responseCallback.mock.calls.map(([response]) => response as LLMResponse)
}

// Feeds fragments through a fresh splitter the way the adapters do, and collects every breath.
const splitAll = (fragments: string[]): string[] => {
  const splitter = createBreathSplitter()
  const breaths: string[] = []
  for (const fragment of fragments) {
    const breath = splitter.push(fragment)
    if (breath !== null) breaths.push(breath)
  }
  const last = splitter.finish()
  if (last !== null) breaths.push(last)
  return breaths
}

describe('createBreathSplitter', () => {
  it('holds a short reply until finish so it is still spoken', () => {
    expect(splitAll(['I am happy for you!'])).toEqual(['I am happy for you!'])
  })

  it('closes a breath at the first boundary and keeps the rest of that fragment', () => {
    expect(splitAll(['This opening clause is long enough', '. Next comes a second clause, plus more.'])).toEqual([
      'This opening clause is long enough.',
      ' Next comes a second clause, plus more.'
    ])
  })

  it('keeps the last clause of a multi-sentence reply', () => {
    expect(
      splitAll(['Sure thing, I can help with that. ', 'Let me know what you need, and I will look into it.'])
    ).toEqual(['Sure thing, I can help with that. Let me know what you need,', ' and I will look into it.'])
  })

  it('cuts at the boundary even when a newline comes before it in the same fragment', () => {
    expect(splitAll(['A long opening line of text', '\nthen a comma, and the rest'])).toEqual([
      'A long opening line of text\nthen a comma,',
      ' and the rest'
    ])
  })

  it('does not cut at a boundary until the buffer reaches the minimum length', () => {
    const splitter = createBreathSplitter()
    expect(splitter.push('Short.')).toBeNull()
    expect(splitter.push(' Still short, yes')).toBeNull()
    expect(splitter.finish()).toBe('Short. Still short, yes')
  })

  it('returns nothing from finish once the buffer is empty', () => {
    const splitter = createBreathSplitter()
    expect(splitter.finish()).toBeNull()

    splitter.push('Hello there, my friend.')
    expect(splitter.finish()).toBe('Hello there, my friend.')
    expect(splitter.finish()).toBeNull()
  })
})

describe('llmOllama breath output', () => {
  it('speaks a short reply as a breath before the final chunk', async () => {
    const responses = await streamOllama(['I am happy for you!'])

    expect(responses.map((r) => [r.breath, r.final])).toEqual([
      ['I am happy for you!', false],
      ['', true]
    ])
  })

  it('keeps the last clause of a multi-sentence reply', async () => {
    const responses = await streamOllama([
      'Sure thing, I can help with that. ',
      'Let me know what you need, and I will look into it.'
    ])

    expect(responses.filter((r) => !r.final).map((r) => r.breath)).toEqual([
      'Sure thing, I can help with that. Let me know what you need,',
      ' and I will look into it.'
    ])
    expect(responses[responses.length - 1].text).toBe(
      'Sure thing, I can help with that. Let me know what you need, and I will look into it.'
    )
  })
})

describe('llmCloud breath output', () => {
  it.each([
    ['Well, hello. Are you there?!', ['Well,', ' hello.', ' Are you there?', '!']],
    ['no mark at all', ['no mark at all']],
    ['Yes. No.\n', ['Yes.', ' No.']],
    ['  \n', []]
  ])('speaks a reply mark by mark, and its last words are the final ones: %j', async (content, breaths) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content } }] })))
    )
    const responseCallback = vi.fn()

    await llmCloud({
      userMessage: 'hi',
      interrupt: 100,
      messages: [],
      latestInterrupt: () => 100,
      llmUrl: 'http://localhost:1234',
      responseCallback
    })

    const responses = responseCallback.mock.calls.map(([response]) => response as LLMResponse)
    expect(responses.map((r) => r.breath)).toEqual(breaths)
    expect(responses.map((r) => r.final)).toEqual(breaths.map((_, i) => i === breaths.length - 1))
  })
})

describe('llmProxy breath output', () => {
  it('speaks a short reply as a breath before the final chunk', async () => {
    const frames = [{ type: 'chunk', content: 'I am happy for you!' }, { type: 'done' }]
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join('')))
    )
    const responseCallback = vi.fn()

    await llmProxy({
      userMessage: 'hi',
      interrupt: 100,
      messages: [],
      latestInterrupt: () => 100,
      responseCallback
    })

    const responses = responseCallback.mock.calls.map(([response]) => response as LLMResponse)
    expect(responses.map((r) => [r.breath, r.final])).toEqual([
      ['I am happy for you!', false],
      ['', true]
    ])
  })
})

describe('proxy speech before socket close', () => {
  function open() {
    const cancel = vi.fn()
    let send!: (line: string) => void
    const body = new ReadableStream({
      start(controller) { send = line => controller.enqueue(new TextEncoder().encode(line)) },
      cancel
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body)))
    const turn = new AbortController()
    const responseCallback = vi.fn()
    const updateMessages = vi.fn()
    const pending = llmProxy({
      userMessage: 'hi', interrupt: 100, messages: [], latestInterrupt: () => 100,
      signal: turn.signal, responseCallback, updateMessages
    })
    return { pending, turn, send, cancel, responseCallback, updateMessages, body }
  }

  it('speaks a complete opening sentence before the next event and flushes the tail on done', async () => {
    const { send, pending, responseCallback, updateMessages, cancel } = open()
    send('data: {"type":"chunk","content":"Start with a shared list."}\r\n\r')
    send('\n')
    await vi.waitFor(() => expect(responseCallback).toHaveBeenCalledTimes(1))
    expect(responseCallback.mock.calls[0][0]).toMatchObject({ breath: 'Start with a shared list.', final: false })
    send('data: {"type":"chunk","content":" Then edit it."}\n\ndata: {"type":"done"}\n\ndata: {"type":"chunk","content":"stale"}\n\n')
    await expect(pending).resolves.toMatchObject({ success: true, fullResponse: 'Start with a shared list. Then edit it.' })
    expect(responseCallback.mock.calls.map(([event]) => event.breath)).toEqual(['Start with a shared list.', ' Then edit it.', ''])
    expect(updateMessages).toHaveBeenCalledOnce()
    expect(cancel).toHaveBeenCalledOnce()
  })

  it.each([
    [['Speak now!'], 'Speak now!', ''],
    [['Start', ' with', ' one.'], 'Start with one.', ''],
    [['Try Hub. Then install'], 'Try Hub.', ' Then install'],
    [['[gesture:wave] Yes! Next'], '[gesture:wave] Yes!', ' Next'],
    [['Ask Dr.', ' Lee.'], 'Ask Dr. Lee.', ''],
    [['Pay 19.', '95 today.'], 'Pay 19.95 today.', ''],
    [['The current price is ', '19.', '95 today.'], 'The current price is 19.95 today.', ''],
    [['Please put a call in to ', 'Dr.', ' Lee.'], 'Please put a call in to Dr. Lee.', ''],
    [['You can find this at ', 'ci.computer', ' right now!'], 'You can find this at ci.computer right now!', ''],
    [['Start with your project, then'], 'Start with your project,', ' then'],
    [['**Alternating sentence race**', ' —'], '**Alternating sentence race** —', ''],
    [['Try a paper scavenger hunt – take turns'], 'Try a paper scavenger hunt –', ' take turns'],
    [['There is one simple rule:', ' no peeking'], 'There is one simple rule:', ' no peeking'],
    [['Draw a picture together; then'], 'Draw a picture together;', ' then'],
    [['Meet in the lobby at 10:', '30 tomorrow.'], 'Meet in the lobby at 10:30 tomorrow.', ''],
    [['Check the schedule at https:', '//ci.computer first.'], 'Check the schedule at https://ci.computer first.', ''],
    [['Take turns reading pages 8–', '10 together.'], 'Take turns reading pages 8–10 together.', ''],
    [['Watch my next gesture [gesture:', 'wave] now.'], 'Watch my next gesture [gesture:wave] now.', ''],
    [['はい。次に進もう。'], 'はい。', '次に進もう。']
  ] as const)('offers the first sentence for speech while the proxy stays open with %j', async (parts, lead, tail) => {
    const { send, pending, responseCallback } = open()
    const chunk = (content: string) => send('data: ' + JSON.stringify({ type: 'chunk', content }) + '\n\n')
    for (const part of parts) chunk(part)
    await vi.waitFor(() => expect(responseCallback).toHaveBeenCalledTimes(1))
    expect(responseCallback.mock.calls[0][0]).toMatchObject({ breath: lead, final: false, bcounter: 0 })
    chunk(' More to come.')
    send('data: {"type":"done"}\n\n')
    const fullResponse = parts.join('') + ' More to come.'
    await expect(pending).resolves.toMatchObject({ success: true, fullResponse })
    expect(responseCallback.mock.calls.map(([event]) => event.breath)).toEqual([lead, tail + ' More to come.', ''])
  })

  it('starts speaking the visible answer while fragmented model markers are still arriving', async () => {
    const { send, pending, responseCallback, updateMessages } = open()
    const chunk = (content: string) => send(`data: ${JSON.stringify({ type: 'chunk', content })}\r\n\r\n`)
    for (const char of '\n</THINK>\n<think>MASK. <think>MASK!</think> MASK?</think>\n') chunk(char)
    chunk('Fresh peaches!<th')
    await vi.waitFor(() => expect(responseCallback).toHaveBeenCalledTimes(1))
    expect(responseCallback.mock.calls[0][0]).toMatchObject({
      text: 'Fresh peaches!', breath: 'Fresh peaches!', final: false
    })
    chunk('ink>MASK.</thi')
    chunk('nk> Two for $5.</th')
    chunk('ink>')
    send('data: {"type":"done"}\n\n')
    const fullResponse = 'Fresh peaches! Two for $5.'
    await expect(pending).resolves.toEqual({ success: true, fullResponse })
    expect(responseCallback.mock.calls.map(([v]) => v.breath)).toEqual(['Fresh peaches!', ' Two for $5.', ''])
    expect(responseCallback.mock.calls.map(([v]) => v.text)).toEqual(['Fresh peaches!', fullResponse, fullResponse])
    expect(updateMessages).toHaveBeenCalledWith('hi', fullResponse)
  })

  it.each([
    ['<think>MASK.</think>Visible!<think>MASK.', 'Visible!'],
    ['Visible!</thi', 'Visible!'],
    ['Visible!<thi', 'Visible!'],
    ['2 < 3, <thread> & <thinkpad>!', '2 < 3, <thread> & <thinkpad>!'],
    ['<think>MASK.</think><think>MASK.</think>はい。', 'はい。']
  ])('keeps only the visible proxy transcript for fragmented %j', async (raw, fullResponse) => {
    const { send, pending, responseCallback, updateMessages } = open()
    for (const content of raw) {
      const frame = `data: ${JSON.stringify({ type: 'chunk', content })}\n\n`
      send(frame.slice(0, 9))
      send(frame.slice(9))
    }
    send('data: {"type":"done"}\n\n')
    await expect(pending).resolves.toEqual({ success: true, fullResponse })
    const responses = responseCallback.mock.calls.map(([v]) => v as LLMResponse)
    expect(responses.map(v => v.breath).join('')).toBe(fullResponse)
    expect(responses.every(v => fullResponse.startsWith(v.text))).toBe(true)
    expect(updateMessages).toHaveBeenCalledWith('hi', fullResponse)
  })

  it('ends a hidden-only response without speaking or writing history', async () => {
    const { send, pending, responseCallback, updateMessages } = open()
    send('data: {"type":"chunk","content":"<think>MASK."}\n\ndata: {"type":"done"}\n\n')
    await expect(pending).resolves.toMatchObject({ success: false })
    expect(responseCallback).not.toHaveBeenCalled()
    expect(updateMessages).not.toHaveBeenCalled()
  })

  it('cancels the buffered tail after an early opening without updating history', async () => {
    const { send, turn, pending, responseCallback, updateMessages } = open()
    send('data: {"type":"chunk","content":"Try Hub. Unfinished"}\n\n')
    await vi.waitFor(() => expect(responseCallback).toHaveBeenCalledTimes(1))
    turn.abort()
    await expect(pending).resolves.toMatchObject({ success: false })
    expect(responseCallback.mock.calls.map(([event]) => event.breath)).toEqual(['Try Hub.'])
    expect(updateMessages).not.toHaveBeenCalled()
  })

  it('drops queued text when interrupted while waiting for the next proxy chunk', async () => {
    const { send, turn, pending, cancel, body, updateMessages, responseCallback } = open()
    send('data: {"type":"chunk","content":"Pending"}\n\n')
    await vi.waitFor(() => expect(body.locked).toBe(true))
    turn.abort()
    await expect(pending).resolves.toMatchObject({ success: false })
    expect(cancel).toHaveBeenCalledOnce()
    expect(responseCallback).not.toHaveBeenCalled()
    expect(updateMessages).not.toHaveBeenCalled()
  })
})

describe('hosted museum voice', () => {
  it('starts a long opening before punctuation without changing the transcript', () => {
    const add = hostedBreaths()
    const intro = 'We can show the client a small demo with a familiar question'
    const outro = ' and follow up with a prototype.'
    expect(add(intro, false)).toEqual(['We can show the client a small demo'])
    expect(add(outro, false)).toEqual([' with a familiar question and follow up with a prototype.'])
    expect(add('', true)).toEqual([])
  })
  it('flushes the short first sentence and a final tail even in one large event', () => {
    const add = hostedBreaths()
    expect(add('Tape is sequential. A disk allows', false)).toEqual(['Tape is sequential.'])
    expect(add(' direct access', true)).toEqual([' A disk allows direct access'])
  })
  it('keeps large unbroken fragments within the speech limit and preserves Unicode', () => {
    const source = 'x'.repeat(319) + '🛰' + 't'.repeat(700)
    const parts = hostedBreaths()(source, true)
    expect(parts.every(p => p.length <= 320 && !/[\uD800-\uDBFF]$/.test(p))).toBe(true)
    expect(parts.join('')).toBe(source)
  })
})
