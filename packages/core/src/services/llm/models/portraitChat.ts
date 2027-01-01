import { hostedJune, type RuntimeAppConfig } from '../../../config/runtimeConfig'
import { consentApplies } from '../../consent/remoteConsent'
import { offerCrisisHelp } from '../../crisis/crisisHelp'
import { urgentReply } from '../config/urgentReply'
import type { LLMMessage } from '../llmTypes'
import { llmProxy } from './llmProxy'
import { portraitOffers } from './portraitOffers'

/** Only the installed web app's same-origin server. The public June visit and
 * native shells have their own separate account and consent flows. */
export function portraitServer(config: RuntimeAppConfig) {
  const { llm } = config
  if (
    typeof globalThis.crypto?.randomUUID !== 'function' ||
    hostedJune(config) !== 'outside' ||
    consentApplies() ||
    llm?.llm_provider !== 'proxy' ||
    llm.proxy_url !== '/api/chat' ||
    llm.activation_state === 'demo-only' ||
    llm.activation_state === 'unverified'
  )
    return
  return { model: llm.proxy_model || undefined }
}

export function portraitSafety(question: string) {
  const urgent = urgentReply(question)
  if (urgent) offerCrisisHelp(question)
  return urgent?.response
}

/** One instance per explicit server conversation. Never share local chat or images. */
export class PortraitChat {
  private history: LLMMessage[] = []
  private readonly sessionId = crypto.randomUUID()

  private readonly name: string
  private readonly model?: string

  constructor(name: string, model?: string) {
    this.name = name
    this.model = model
  }

  async reply(question: string, signal: AbortSignal, onText: (fragment: string) => void) {
    signal.throwIfAborted()
    const local = portraitSafety(question)
    if (local) {
      onText(local)
      return local
    }
    const prompt =
      'You are ' +
      this.name +
      ', an AI assistant on a live call. Use up to 18 words total. ' +
      'Open with a concrete answer in five words. Add one brief detail only if useful. ' +
      'Give one name when asked. Use plain speech. No lists. For ads, use only facts in this request. ' +
      'Never invent a place of origin, harvest time, price, discount, trial or perk. ' +
      'Repeat confirmed terms verbatim if requested, otherwise omit them.'
    const previous = this.history.at(-2)
    const output = portraitOffers(question, onText, previous?.role === 'user' ? previous.content : '')
    const reply = await llmProxy({
      llmUrl: '/api/chat',
      llmModel: this.model,
      interrupt: 0,
      latestInterrupt: 0,
      messages: [{ role: 'system', content: prompt }, ...this.history],
      sessionId: this.sessionId,
      userMessage: question,
      signal,
      onVisibleText: output.push
    })
    signal.throwIfAborted()
    if (!reply.success || !reply.fullResponse?.trim()) throw Error('Incomplete reply')
    const answer = output.finish()
    signal.throwIfAborted()
    this.history.push({ role: 'user', content: question }, { role: 'assistant', content: answer })
    this.history = this.history.slice(-8)
    return answer
  }
}
