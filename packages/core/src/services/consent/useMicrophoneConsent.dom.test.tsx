import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppConfigState, initialAppConfig } from '../../app/appConfig'
import { LLMSettingsState } from '../../config/settingsStore'
import {
  __resetConsentForTests,
  answerConsent,
  ConsentStore,
  registerConsentPresenter,
  requireConsent,
  withdrawConsent
} from './remoteConsent'
import { useMicrophoneConsent } from './useMicrophoneConsent'

const saved = LLMSettingsState.get()
const origin = 'https://speech.example'
let unregister: () => void
beforeEach(() => {
  localStorage.clear()
  __resetConsentForTests()
  registerServer(origin)
  unregister = registerConsentPresenter()
})
afterEach(() => {
  unregister()
  AppConfigState.set(initialAppConfig)
  LLMSettingsState.set(saved)
  vi.restoreAllMocks()
})

function registerServer(url: string) {
  LLMSettingsState.set({ ...saved, llm_provider: 'proxy', proxy_url: url + '/api/chat' })
}
function setup() {
  const stopListening = vi.fn()
  const turnOn = vi.fn(() => AppConfigState.set({ ...initialAppConfig, microphone: true }))
  const { result, unmount } = renderHook(() => useMicrophoneConsent(true, stopListening))
  act(() => result.current.withVoiceConsent(turnOn))
  return { stopListening, turnOn, unmount, result }
}

describe('hands-free capture consent', () => {
  it('keeps web activation synchronous during the user gesture', () => {
    const { turnOn } = setup()
    expect(turnOn).toHaveBeenCalledTimes(1)
  })

  it.each(['pagehide', 'stop', 'unmount', 'route change'])('discards a delayed yes after %s', async (event) => {
    requireConsent()
    const { turnOn, unmount, result } = setup()
    expect(ConsentStore.get().question?.destination.id).toBe(origin)
    act(() => {
      if (event === 'pagehide') window.dispatchEvent(new Event('pagehide'))
      if (event === 'stop') result.current.cancelVoiceConsent()
      if (event === 'unmount') unmount()
      if (event === 'route change') registerServer('https://other.example')
    })
    await act(async () => answerConsent(true))
    expect(turnOn).not.toHaveBeenCalled()
  })

  it.each(['hidden', 'withdraw'])('closes an active mic on %s and requires a new gesture', async (event) => {
    requireConsent()
    const { stopListening, turnOn } = setup()
    await act(async () => answerConsent(true))
    expect(turnOn).toHaveBeenCalledTimes(1)
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(event === 'hidden')
    act(() => {
      if (event === 'hidden') document.dispatchEvent(new Event('visibilitychange'))
      else withdrawConsent(origin)
    })
    hidden.mockReturnValue(false)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(stopListening).toHaveBeenCalledTimes(1)
    expect(AppConfigState.get().microphone).toBe(false)
    expect(turnOn).toHaveBeenCalledTimes(1)
  })
})
