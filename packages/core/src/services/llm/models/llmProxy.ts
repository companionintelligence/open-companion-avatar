/**
 * Backend-proxy LLM implementation.
 *
 * Streams from the same-origin BFF (`/api/chat`) which brokers to a
 * server-configured upstream (Ollama / OpenAI-compatible / CI-Server). The proxy
 * emits normalized SSE events `{"type":"chunk"|"done"|"error", ...}`; this reader
 * reassembles partial SSE lines across chunk boundaries and feeds content through
 * the same "breath" chunking as the direct-Ollama path for TTS.
 *
 * A cancelled turn aborts the request, which cancels the upstream generation.
 */

import { askToSend, ConsentDeclinedError, consentApplies, serverDestination } from '../../consent/remoteConsent'
import { linkSignals, readLatestInterrupt } from '../llmInterrupt'
import type { LLMMessage, LLMParams, LLMResult } from '../llmTypes'
import { hostedJune } from '../../../config/runtimeConfig'
import { createBreathSplitter, hostedBreaths, MIN_BREATH_LENGTH } from './breathSplit'

// Match the gateway's history window before serializing. Bound escaped UTF-8
// bytes as well, leaving room for the envelope within the 32 KiB request.
function hostedHistory(rows: LLMMessage[]) {
  const keep: LLMMessage[] = []
  const utf8 = new TextEncoder()
  let budget = 30000
  for (const row of rows.slice(-11).reverse()) {
    if (row.role === 'system') continue
    budget -= utf8.encode(JSON.stringify(row)).length + 1
    if (budget < 0 && keep.length) break
    keep.unshift(row)
  }
  return keep
}

export async function llmProxy(params: LLMParams): Promise<LLMResult> {
  const {
    userMessage,
    interrupt,
    messages,
    llmUrl = '/api/chat',
    llmModel,
    sessionId,
    latestInterrupt,
    signal,
    responseCallback,
    updateMessages,
    setThinking
  } = params

  // Re-read on every guard so a newer user turn cancels this stream mid-flight.
  const latest = () => readLatestInterrupt(latestInterrupt)

  const controller = new AbortController()
  const requestSignal = linkSignals(controller.signal, signal)

  // In the apps nothing is sent to this server until the person has allowed it (remoteConsent.ts).
  if (consentApplies() && !(await askToSend(llmUrl, 'chat', requestSignal))) {
    if (requestSignal.aborted) return { success: false, error: new Error('interrupted') }
    return { success: false, error: new ConsentDeclinedError(serverDestination(llmUrl)?.name ?? llmUrl) }
  }

  if (requestSignal.aborted || latest() > interrupt) return { success: false, error: new Error('interrupted') }
  setThinking?.(true)

  const rcounter = 1000
  let fragmentCounter = 0
  let fullResponse = ''
  const splitter = createBreathSplitter()
  const hosted = hostedJune() === 'live' && llmUrl === '/api/chat' ? hostedBreaths() : null

  const emitBreath = (breath: string) => {
    responseCallback?.({
      text: fullResponse,
      breath,
      ready: true,
      final: false,
      interrupt,
      rcounter,
      bcounter: fragmentCounter
    })
    fragmentCounter++
  }

  const breathHelper = (fragment: string | null = null, finished = false) => {
    if (latest() > interrupt) {
      return
    }

    if (hosted) {
      for (const breath of hosted(fragment ?? '', finished)) emitBreath(breath)
    } else if (fragment) {
      let breath = splitter.push(fragment)
      // A server may emit the entire opening sentence as a single SSE event.
      // Do not wait for a second punctuation mark or a remote stream close.
      if (breath === null && fragmentCounter === 0 && fullResponse.length >= MIN_BREATH_LENGTH &&
          /[.!?。！？]\s*$/u.test(fragment)) breath = splitter.finish()
      if (breath !== null) emitBreath(breath)
    }

    if (finished) {
      // The buffered tail is the reply's last breath, so it is spoken before the final chunk.
      const leftover = splitter.finish()
      if (leftover !== null) emitBreath(leftover)

      if (fullResponse.length && responseCallback) {
        responseCallback({
          text: fullResponse,
          breath: '',
          ready: true,
          final: true,
          interrupt
        })
      }
    }
  }

  try {
    const allMessages = [...messages, { role: 'user' as const, content: userMessage }]

    const response = await fetch(llmUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: (hosted ? hostedHistory(allMessages) : allMessages).map((m) => ({ role: m.role, content: m.content })),
        model: llmModel || undefined,
        sessionId
      }),
      signal: requestSignal,
      // A redirect would pass the conversation on to a host the person was not asked about.
      ...(consentApplies() && { redirect: 'error' as const })
    })

    if (!response.ok || !response.body) {
      setThinking?.(false)
      return { success: false, error: new Error(`Proxy responded ${response.status}`) }
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let completed = false
    const stop = () => { void reader.cancel().catch(() => {}) }
    requestSignal.addEventListener('abort', stop, { once: true })
    try {
      readStream: while (!requestSignal.aborted && latest() <= interrupt) {
        const { done, value } = await reader.read()
        if (done || requestSignal.aborted || latest() > interrupt) break
        buffer += decoder.decode(value, { stream: true })
        // Accept LF and CRLF even when the delimiter spans reads.
        let sep: RegExpExecArray | null
        while ((sep = /\r?\n\r?\n/.exec(buffer))) {
          const frame = buffer.slice(0, sep.index)
          buffer = buffer.slice(sep.index + sep[0].length)
          for (const line of frame.split('\n')) {
            const trimmed = line.trim()
            if (!trimmed.startsWith('data:')) continue
            const data = trimmed.slice(5).trim()
            if (!data) continue

            let event: { type?: string; content?: string; message?: string }
            try {
              event = JSON.parse(data)
            } catch {
              continue
            }

            if (requestSignal.aborted || latest() > interrupt) break readStream
            if (event.type === 'chunk' && typeof event.content === 'string' && event.content) {
              fullResponse += event.content
              breathHelper(event.content, false)
            } else if (event.type === 'error') {
              setThinking?.(false)
              return { success: false, error: new Error(event.message || 'proxy error') }
            } else if (event.type === 'done') {
              completed = true
              break readStream
            }
          }
        }
      }
    } finally {
      requestSignal.removeEventListener('abort', stop)
      stop()
    }

    if (requestSignal.aborted || latest() > interrupt) {
      controller.abort()
      setThinking?.(false)
      return { success: false, error: new Error('interrupted') }
    }
    // The museum verifies the last token before sending done. A connection can
    // close after a spoken clause. Other proxies may still end their turn at EOF.
    if (!completed && response.headers?.has('X-Museum-Source')) {
      setThinking?.(false)
      return { success: false, error: new Error('Incomplete museum reply') }
    }
    updateMessages?.(userMessage, fullResponse)
    setThinking?.(false)
    breathHelper(null, true)

    return { success: true, fullResponse }
  } catch (err) {
    setThinking?.(false)
    if (requestSignal.aborted || (err as Error).name === 'AbortError') {
      return { success: false, error: new Error('interrupted') }
    }
    console.error('LLM: Proxy reasoning error', err)
    return { success: false, error: err as Error }
  }
}
