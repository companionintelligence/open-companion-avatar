import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LLMMessage, LLMParams } from '../llmTypes'
import { llmProxy } from './llmProxy'
import { speechModel } from './speechTurn'

const system: LLMMessage = { role: 'system', content: 'Stay in character.\nAnswer briefly.' }
const user = (content: string): LLMMessage => ({ role: 'user', content })
const pair = (i: number): LLMMessage[] => [user(`Question ${i}`), { role: 'assistant', content: `Answer ${i}` }]
const turns = (n: number) => Array.from({ length: n }, (_, i) => pair(i)).flat()
const current = 'What happened next?'

async function send(messages: LLMMessage[], override: Partial<LLMParams> = {}) {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
    new Response('data: {"type":"chunk","content":"Hello."}\n\ndata: {"type":"done"}\n\n'))
  vi.stubGlobal('fetch', fetch)
  const updateMessages = vi.fn()
  const result = await llmProxy({
    messages, userMessage: current, llmModel: speechModel, latestInterrupt: 0, interrupt: 0, updateMessages, ...override
  })
  const requests = fetch.mock.calls.map(([, init]) => JSON.parse(String(init.body)))
  return { result, requests, updateMessages }
}

afterEach(() => vi.unstubAllGlobals())

describe('selective worker history', () => {
  it('omits an interrupted question before the first token and keeps complete exchanges in order', async () => {
    const history = [system, ...pair(0), user('interrupted'), ...pair(1), user('cut short')]
    const copy = structuredClone(history)
    const { requests, result, updateMessages } = await send(history)
    expect(requests).toHaveLength(1)
    expect(requests[0].messages).toEqual([system, ...turns(2), user(current)])
    expect(history).toEqual(copy)
    expect(updateMessages).toHaveBeenCalledWith(current, 'Hello.')
    expect(result.success).toBe(true)
  })

  it.each([8, 9, 40])('sends the newest eight pairs after %i completed turns', async count => {
    const history = turns(count)
    const { requests } = await send([system, ...history])
    expect(requests[0].messages).toEqual([system, ...history.slice(-16), user(current)])
    expect(requests[0]).not.toHaveProperty('voice')
  })

  it('keeps an optional system absent, ignores orphan answers and never copies extra fields', async () => {
    const history = [{ role: 'assistant' as const, content: 'private fragment' }, ...pair(0)]
    Object.assign(history[1], { private: true })
    const { requests } = await send(history)
    expect(requests[0].messages).toEqual([...pair(0), user(current)])
  })

  it('keeps long ordinary text and removes the oldest pair as a unit at the wire limit', async () => {
    const instruction = { ...system, content: 'i'.repeat(1780) }
    const recent = [user('Café in 東京?'), { role: 'assistant' as const, content: 'A place near the lake.' }]
    const question = 'Which café? '.repeat(110)
    const { requests } = await send([instruction, user('🌤'.repeat(1500)), pair(0)[1], ...recent], { userMessage: question })
    expect(requests[0].messages).toEqual([instruction, ...recent, user(question)])
  })

  it.each([
    [[system], '🌤'.repeat(2049)],
    [[{ ...system, content: 'i'.repeat(8193) }], current],
    [[{ ...system, content: 'i'.repeat(6000) }], 'q'.repeat(2400)]
  ] as const)('rejects an oversized instruction or current turn before claiming the reservation (%#)', async (messages, userMessage) => {
    const speechTurn = { claim: vi.fn(), cancel: vi.fn(async () => {}) }
    const { result, requests, updateMessages } = await send([...messages], { userMessage, speechTurn })
    expect(result.success).toBe(false)
    expect(result.error?.message).toMatch(/too long/i)
    expect(requests).toHaveLength(0)
    expect(speechTurn.claim).not.toHaveBeenCalled()
    expect(speechTurn.cancel).toHaveBeenCalledOnce()
    expect(updateMessages).not.toHaveBeenCalled()
  })

  it('leaves other proxy models and their histories alone', async () => {
    const messages = [system, ...turns(9), user('interrupted')]
    const { requests } = await send(messages, { llmModel: 'qwen4:35b-a3b' })
    expect(requests[0].messages).toEqual([...messages, user(current)])
  })
})
