import type { ResolvedConfig } from '../config.js'
import type { ChatMessage } from './types.js'

const isSession = (s: unknown): s is string =>
  typeof s === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(s)

export function speechSession(cfg: ResolvedConfig, requested: unknown, session: unknown) {
  if (!cfg.speechLoad || cfg.upstream !== 'openai' || cfg.openaiModel !== 'qwen4:35b-a3b' ||
      requested !== cfg.openaiModel || !isSession(session)) return
  try {
    const url = new URL(cfg.openaiUrl)
    if (url.protocol === 'https:' && url.pathname === '/api/inference/pool/v1' && !url.search &&
        !url.hash && !url.username && !url.password) return session
  } catch { return }
}

/** Use the Hub's native Ollama load-only route, never a dummy generation on the chat endpoint. */
export async function loadOnly(cfg: ResolvedConfig, session: string, signal: AbortSignal) {
  const response = await fetch(cfg.openaiUrl.slice(0, -3) + '/api/chat', {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      'X-Hub-Pool-Session': session,
      authorization: 'Bearer ' + cfg.openaiApiKey
    },
    body: JSON.stringify({ model: cfg.openaiModel, messages: [], stream: false }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(Math.min(cfg.requestTimeoutMs, 30000))])
  })
  if (!response.ok) {
    await response.body?.cancel()
    return false
  }
  const result = await response.json() as { model?: unknown; done?: unknown; done_reason?: unknown; message?: { content?: unknown }; eval_count?: unknown }
  return result?.model === cfg.openaiModel && result.done === true && result.done_reason === 'load' && !result.message?.content && !result.eval_count
}

export const selectiveModel = 'ci-avatar-selective-35b-a3b'
// Only updated workers accept extended replies. Reserve and commit the same budget.
export function selectiveResponseLimit() {
  const configured = process.env.APP_SELECTIVE_MAX_TOKENS
  if (configured === '256') return 256
  return configured === '192' ? 192 : 128
}
const validTicket = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
export type VoiceCommit = { session: string; action: 'commit'; ticket: string }
type Voice = VoiceCommit | { session: string; action: 'start' } | { session: string; action: 'cancel'; ticket: string }

/** Only a deliberately configured Hub endpoint can ever see a speech control or a ticket. */
export function parseVoice(cfg: ResolvedConfig, requested: unknown, value: unknown, messages: ChatMessage[]): Voice | undefined {
  if (cfg.upstream !== 'openai' || cfg.openaiModel !== selectiveModel || requested !== selectiveModel || !value || typeof value !== 'object') return
  let url: URL
  try { url = new URL(cfg.openaiUrl) } catch { return }
  const local = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password ||
      url.pathname !== '/api/inference/pool/v1' || url.search || url.hash) return

  const { session, action, ticket } = value as Partial<Record<'session' | 'action' | 'ticket', unknown>>
  if (!isSession(session)) return
  if (action === 'cancel' && validTicket(ticket) && messages.length === 0) return { action, session, ticket }
  if (messages[0]?.role !== 'system' || !messages.every(m => m && typeof m.content === 'string' &&
      m.content.trim() && Buffer.byteLength(m.content) <= 8192 && Object.keys(m).length === 2)) return
  const history = /^(1|true|on|yes)$/i.test(process.env.APP_SELECTIVE_HISTORY?.trim() ?? '')
  if (messages.length > (history ? 18 : 2) || !messages.every((m, i) =>
    i === 0 || m.role === (i % 2 ? 'user' : 'assistant'))) return
  if (action === 'start' && messages.length % 2 === 1 && ticket === undefined) return { action, session }
  if (action === 'commit' && validTicket(ticket) && messages.length % 2 === 0) {
    return { action, session, ticket }
  }
}

/** Do not echo upstream headers, errors, session details or any extra model output. */
export async function voiceControl(cfg: ResolvedConfig, voice: Exclude<Voice, VoiceCommit>, messages: ChatMessage[]) {
  const { session, ...ci_voice } = voice
  const res = await fetch(cfg.openaiUrl + '/chat/completions', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(Math.min(cfg.requestTimeoutMs, 3000)),
    headers: {
      'content-type': 'application/json',
      'X-Hub-Pool-Session': session,
      authorization: 'Bearer ' + cfg.openaiApiKey
    },
    body: JSON.stringify({ model: selectiveModel, temperature: 0, max_tokens: selectiveResponseLimit(), ci_voice, messages })
  })
  if (voice.action === 'start' && res.status === 409) {
    const refusal = await res.json() as { error?: { code?: unknown } }
    if (refusal?.error?.code === 'voice_slot_busy') return { error: { code: 'voice_slot_busy' } }
    return
  }
  if (!res.ok) {
    await res.body?.cancel()
    return
  }
  const data = await res.json() as { model?: unknown; ci_voice?: { ticket?: unknown; status?: unknown } }
  if (data?.model !== selectiveModel) return
  const result = data.ci_voice
  if (voice.action === 'cancel' && result?.status === 'cancelled') return { cancelled: true }
  if (voice.action === 'start' && result?.status === 'listening' && validTicket(result.ticket)) return { ticket: result.ticket }
}
