import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LLMResponse } from '../llmTypes'
import { llmProxy } from './llmProxy'

afterEach(() => {
  vi.unstubAllGlobals()
})

const opening = 'The tape stores records.'
const tail = ' And more'
const data = (row: object) => 'data: ' + JSON.stringify(row) + '\n\n'
const partial = data({ type: 'chunk', content: opening }) + data({ type: 'chunk', content: tail })

async function read(ending: string, museum = true) {
  const headers = new Headers({ 'Content-Type': 'text/event-stream' })
  if (museum) headers.set('X-Museum-Source', 'example-worker')
  vi.stubGlobal('fetch', async () => new Response(partial + ending, { headers }))
  const spoken: LLMResponse[] = []
  const history = vi.fn()
  const thinking = vi.fn()
  const result = await llmProxy({
    userMessage: 'What did it store?',
    interrupt: 1,
    latestInterrupt: 1,
    messages: [],
    responseCallback: (row) => spoken.push(row),
    updateMessages: history,
    setThinking: thinking
  })
  expect(thinking).toHaveBeenLastCalledWith(false)
  return { result, spoken, history }
}

describe('museum proxy completion', () => {
  it.each([
    ['early EOF', ''],
    ['truncated terminal frame', 'data: {"type":"done"}\n'],
    ['server error after speech began', data({ type: 'error', message: 'No verified tour reply' })]
  ])('discards the unsaid tail and skips history on %s', async (_, ending) => {
    const { result, spoken, history } = await read(ending)
    expect(result.success).toBe(false)
    expect(history).not.toHaveBeenCalled()
    expect(spoken.map(({ breath, final }) => [breath, final])).toEqual([[opening, false]])
  })

  it.each([
    ['museum completion', true, data({ type: 'done' })],
    ['legacy proxy EOF', false, '']
  ] as const)('finishes the last breath and records the turn once on %s', async (_, museum, ending) => {
    const { result, spoken, history } = await read(ending, museum)
    expect(result).toEqual({ success: true, fullResponse: opening + tail })
    expect(history).toHaveBeenCalledExactlyOnceWith('What did it store?', opening + tail)
    expect(spoken.map(({ breath, final }) => [breath, final])).toEqual([[opening, false], [tail, false], ['', true]])
  })
})
