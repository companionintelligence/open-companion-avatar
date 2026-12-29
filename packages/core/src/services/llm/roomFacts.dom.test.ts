import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { aiNoticeTold } from '../safety/aiNotice'
import { setRealRoom } from '../stage/realRoom'
import { roomFacts, roomFactsFor } from './config/roomFacts'
import { useLLMService } from './llmService'
import type { LLMResponse } from './llmTypes'

const lab = 'datacenter-1970s'
const bay = 'retrofutura'
const testRequest = { human: true, final: true, bargein: false, interrupt: 1 }
const url = window.location.href

describe('local exhibit answers', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('no requests expected')))
    )
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', url)
    setRealRoom({ state: 'off' })
  })

  function open(scene: string, activation: 'chat-only' | 'unverified' = 'chat-only') {
    window.history.replaceState({}, '', '?env=' + scene)
    const responses: LLMResponse[] = []
    const onResponse = (reply: LLMResponse) => responses.push(reply)
    const config = { llm_provider: 'proxy', activation_state: activation } as const
    const { result } = renderHook(() => useLLMService({ config, onResponse }))
    async function ask(text: string, roomFactId?: string) {
      responses.length = 0
      await act(async () => {
        await result.current.actions.processUserInput({ ...testRequest, text, roomFactId })
      })
      return responses.map(({ breath }) => breath).join('')
    }
    return { result, ask, responses }
  }

  it.each(roomFacts)('keeps picker and typed questions for $id off the chat server', async (fact) => {
    const { result, ask, responses } = open(fact.sceneId)
    await waitFor(() => expect(result.current.state.ready).toBe(true))
    for (const id of [undefined, fact.id]) {
      expect(await ask(fact.question, id)).toBe(fact.answer)
      expect(responses.every((r) => r.roomFactId === fact.id && r.notice)).toBe(true)
      expect(responses.filter(({ final }) => final)).toHaveLength(1)
      expect(responses.at(-1)?.text).toBe(fact.answer)
    }
    expect(fetch).not.toHaveBeenCalled()
    expect(result.current.state.messages.slice(1)).toEqual([])
  })

  it('works before verification and never uses the room guide for ordinary chat', async () => {
    const { ask, responses } = open(lab, 'unverified')
    expect(await ask('John, what do the tape drives behind you do? Give me one short sentence.')).toContain(
      'magnetic tape'
    )
    expect(responses[0].roomFactId).toBe('datacenter-1970s.tape')
    expect(await ask('What do tape drives cost?')).toContain('not connected')
    expect(responses[0].roomFactId).toBeUndefined()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps later model turns separate even when the server echoes an exhibit label and ID', async () => {
    aiNoticeTold()
    const [pick] = roomFactsFor(lab)
    const { result, ask, responses } = open(lab)
    await waitFor(() => expect(result.current.state.ready).toBe(true))
    expect(await ask(pick.question, pick.id)).toBe(pick.answer)
    const chunk = { type: 'chunk', content: pick.answer, roomFactId: pick.id, notice: true }
    const sent: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        sent.push(String(init?.body))
        return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: {"type":"done"}\n\n`)
      })
    )
    expect(await ask('Tell me a story about computing')).toBe(pick.answer)
    expect(sent).toHaveLength(1)
    expect(sent[0]).not.toContain(pick.answer)
    expect(sent[0]).not.toContain(pick.question)
    expect(sent[0]).not.toContain(pick.id)
    expect(responses.every((r) => !r.roomFactId && !r.notice)).toBe(true)
  })

  it('rejects stale, altered and AR picks locally, including a valid question from another room', async () => {
    const { result, ask, responses } = open(lab)
    await waitFor(() => expect(result.current.state.ready).toBe(true))
    const [pick] = roomFactsFor(lab)
    expect(await ask(pick.question, roomFactsFor(bay)[0].id)).toContain('isn’t available')
    expect(await ask('Tell me my private notes', pick.id)).toContain('isn’t available')
    expect(await ask(pick.question, 'spoof')).toContain('isn’t available')
    act(() => setRealRoom({ state: 'looking' }))
    expect(await ask(pick.question, pick.id)).toContain('isn’t available')
    expect(responses[0].roomFactId).toBeUndefined()
    expect(fetch).not.toHaveBeenCalled()
    expect(result.current.state.messages.slice(1)).toEqual([])
  })

  it('keeps emergency support ahead of guide validation', async () => {
    const { result, ask, responses } = open(lab)
    expect(await ask('I don’t want to live any more', roomFactsFor(lab)[0].id)).toMatch(/emergency number/)
    expect(responses[0].roomFactId).toBeUndefined()
    expect(fetch).not.toHaveBeenCalled()
    expect(result.current.state.messages.slice(1)).toEqual([])
  })
})
