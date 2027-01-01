import { consentApplies, hasConsent, serverDestination } from '../../consent/remoteConsent'
import type { LLMConfig } from '../config/llmConfig'
import type { LLMMessage } from '../llmTypes'
import { hostedJune } from '../../../config/runtimeConfig'
import { loadQwen, prepareSpeech, speechModel } from './speechTurn'

export function usesSpeechLoad(config: LLMConfig) {
  return config.llm_provider === 'proxy' && (config.proxy_model === speechModel ||
    (config.proxy_model === 'qwen4:35b-a3b' && config.speech_load === true))
}

export function speechOnset(config: LLMConfig, history: LLMMessage[]) {
  if (config.activation_state === 'unverified' || config.activation_state === 'demo-only' ||
      !usesSpeechLoad(config) ||
      history.length !== 1 || history[0].role !== 'system' || !history[0].content.trim() ||
      !globalThis.crypto?.randomUUID || !globalThis.AbortSignal?.timeout) return

  const url = config.proxy_url || '/api/chat'
  if (url === '/api/chat' && hostedJune() === 'live') return
  if (url !== '/api/chat') {
    try {
      const endpoint = new URL(url)
      if (endpoint.protocol !== 'https:' || endpoint.pathname !== '/api/chat' || endpoint.search ||
          endpoint.hash || endpoint.username || endpoint.password) return
    } catch { return }
  }
  const destination = serverDestination(url)
  // Never open a consent dialog in response to a sound.
  if (consentApplies() && destination && !hasConsent(destination.id, 'chat')) return
  if (config.proxy_model === 'qwen4:35b-a3b') return loadQwen(url)
  return prepareSpeech(url, history[0].content)
}
