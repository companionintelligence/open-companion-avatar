import type { LLMMessage } from '../llmTypes'

export const speechModel = 'ci-avatar-selective-35b-a3b'
export class VoiceSlotBusyError extends Error {
  constructor() {
    super('The voice server is busy. Please try again in a moment.')
  }
}

type Receipt = { action: 'commit'; ticket: string; session: string }

/** No microphone data or new transcript. Snapshot only the fields serialized for chat. */
export function prepareSpeech(url: string, system: string, previous: readonly LLMMessage[] = []) {
  const prefix = [{ role: 'system', content: system }, ...previous.map(({ role, content }) => ({ role, content }))]
  const session = crypto.randomUUID()
  const expires = Date.now() + 11000 // leave a second for delivery before the worker's 12 s expiry
  let closed = false

  async function control(action: 'start' | 'cancel', ticket?: string) {
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: speechModel,
        messages: action === 'start' ? prefix : [],
        voice: { action, session, ticket }
      }),
      signal: AbortSignal.timeout(action === 'start' ? 3000 : 1500)
    })
    // A refused reservation must not fall through to an unreserved chat request.
    if (action === 'start' && res.status === 409) {
      const result = await res.json()
      if (result?.error?.code === 'voice_slot_busy') return new VoiceSlotBusyError()
      return
    }
    if (res.ok && action === 'start') {
      const result = await res.json()
      if (typeof result?.ticket === 'string' && /^[a-f0-9]{64}$/.test(result.ticket)) return result.ticket as string
    } else {
      await res.body?.cancel()
    }
    return undefined
  }

  // Wait for a late receipt even on a misfire so the worker can release the slot immediately.
  const receipt = control('start').catch(() => undefined)
  const cancel = async () => {
    if (closed) return
    closed = true
    const ticket = await receipt
    if (typeof ticket === 'string') await control('cancel', ticket).catch(() => undefined)
  }

  return {
    cancel,
    async claim(endpoint: string, model: string | undefined, history: LLMMessage[], signal: AbortSignal): Promise<Receipt | VoiceSlotBusyError | undefined> {
      if (closed) return
      if (endpoint !== url || model !== speechModel || history.length !== prefix.length ||
          prefix.some((m, i) => m.role !== history[i].role || m.content !== history[i].content) || Date.now() >= expires) {
        void cancel()
        return
      }
      // A missing acknowledgement cannot hold up a recognized utterance.
      let timer: ReturnType<typeof setTimeout> | number | undefined
      const grace = new Promise<undefined>(resolve => { timer = setTimeout(resolve, 120) })
      const ticket = await Promise.race([receipt, grace])
      clearTimeout(timer)
      if (closed || !ticket) {
        void cancel()
        return
      }
      if (signal.aborted || Date.now() >= expires) {
        void cancel()
        return
      }
      if (ticket instanceof VoiceSlotBusyError) return ticket
      closed = true
      return { action: 'commit', session, ticket }
    }
  }
}

export type SpeechTurn = ReturnType<typeof prepareSpeech> & { loadSession?: string }

/** Ollama supports loading alone. Generation is independent and never waits on this request. */
export function loadQwen(url: string): SpeechTurn {
  const session = crypto.randomUUID()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30000)
  void fetch(url, {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'qwen4:35b-a3b', messages: [], voice: { action: 'load', session } }),
    signal: controller.signal
  }).then(res => res.body?.cancel()).catch(() => undefined).finally(() => clearTimeout(timer))
  return {
    loadSession: session,
    cancel: async () => controller.abort(),
    claim: async () => undefined
  }
}
