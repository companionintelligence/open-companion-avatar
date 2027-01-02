import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { __resetConsentForTests, answerConsent, ConsentStore, registerConsentPresenter } from '../consent/remoteConsent'
import { aiNoticeTold } from '../safety/aiNotice'
import { useLLMService } from './llmService'

type Shell = Window & { __TAURI_INTERNALS__?: unknown }

beforeEach(() => {
  localStorage.clear()
  aiNoticeTold()
  __resetConsentForTests()
  ;(window as Shell).__TAURI_INTERNALS__ = {}
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  delete (window as Shell).__TAURI_INTERNALS__
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it.each([
  ['http://localhost:11434', 'localhost:11434'],
  ['localhost:11434', 'localhost:11434'],
  ['localhost', 'localhost:11434'],
  ['192.0.2.20', '192.0.2.20:11434']
])('asks once, by the address it sends to, before the first message to %s', async (address, name) => {
  vi.stubGlobal('fetch', async () =>
    new Response(JSON.stringify({ message: { role: 'assistant', content: 'Hello there.' }, done: true }) + '\n')
  )
  registerConsentPresenter()
  const asked: string[] = []
  const answering = setInterval(() => {
    const { question } = ConsentStore.get()
    if (!question) return
    asked.push(question.destination.name)
    answerConsent(true)
  }, 5)
  const config = { llm_provider: 'ollama', activation_state: 'chat-only', ollama_url: address, ollama_model: 'm' } as const
  const { result } = renderHook(() => useLLMService({ config, onResponse: vi.fn() }))
  await waitFor(() => expect(result.current.state.ready).toBe(true))
  const said = { text: 'What time is it?', human: true, final: true, bargein: false, interrupt: Date.now() }
  await act(async () => void (await result.current.actions.processUserInput(said)))
  clearInterval(answering)
  expect(asked).toEqual([name])
})
