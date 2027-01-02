/**
 * Backend-proxy LLM implementation.
 *
 * Streams from the same-origin BFF (`/api/chat`) which brokers to a
 * server-configured upstream (Ollama / OpenAI-compatible / CI-Server). The proxy
 * emits normalized SSE events `{"type":"chunk"|"done"|"error", ...}`; this reader
 * reassembles partial SSE lines, sends a complete opening sentence to speech as
 * soon as possible and uses the ordinary breath splitter for the rest.
 *
 * A cancelled turn aborts the request, which cancels the upstream generation.
 */

import { askToSend, ConsentDeclinedError, consentApplies, serverDestination } from '../../consent/remoteConsent'
import { linkSignals, readLatestInterrupt } from '../llmInterrupt'
import type { LLMMessage, LLMParams, LLMResult } from '../llmTypes'
import { hostedJune } from '../../../config/runtimeConfig'
import { createBreathSplitter, hostedBreaths } from './breathSplit'
import { createProxyAnswer } from './proxyAnswer'
import { selectiveHistory, SelectiveInputError } from './selectiveHistory'
import { speechModel, VoiceSlotBusyError } from './speechTurn'
import { spokenOpening } from './spokenOpening'
import { proxyOpeningEnd } from './proxyOpening'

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

export async function llmProxy(params: LLMParams & {
  /** Consumers with their own playback queue require an explicit end event. */
  onVisibleText?: (fragment: string) => void
}): Promise<LLMResult> {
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
  const answer = createProxyAnswer()
  const splitter = createBreathSplitter()
  const hosted = hostedJune() === 'live' && llmUrl === '/api/chat'
  const spoken = hosted ? hostedBreaths() : params.speechTurn ? spokenOpening() : null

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

    if (spoken) {
      for (const breath of spoken(fragment ?? '', finished)) emitBreath(breath)
    } else if (fragment && fragmentCounter === 0) {
      // Never pass an undecided opening to the normal splitter. It could
      // mistake punctuation inside a decimal or a title for a boundary.
      const end = proxyOpeningEnd(fullResponse)
      if (end) {
        emitBreath(fullResponse.slice(0, end))
        if (end < fullResponse.length) splitter.push(fullResponse.slice(end))
      }
    } else if (fragment) {
      const breath = splitter.push(fragment)
      if (breath !== null) emitBreath(breath)
    }

    if (finished) {
      // The buffered tail is the reply's last breath, so it is spoken before the final chunk.
      const leftover = !spoken && fragmentCounter === 0 ? fullResponse : splitter.finish()
      if (leftover?.trim()) emitBreath(leftover)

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
    const allMessages = !hosted && llmModel === speechModel
      ? selectiveHistory(messages, userMessage)
      : [...messages, { role: 'user' as const, content: userMessage }]
    if (allMessages instanceof SelectiveInputError) {
      void params.speechTurn?.cancel()
      setThinking?.(false)
      return { success: false, error: allMessages }
    }

    const voice = !hosted && params.speechTurn
      ? await params.speechTurn.claim(llmUrl, llmModel, allMessages.slice(0, -1), requestSignal)
      : undefined
    if (requestSignal.aborted || latest() > interrupt) return { success: false, error: new Error('interrupted') }
    if (voice instanceof VoiceSlotBusyError) {
      setThinking?.(false)
      return { success: false, error: voice }
    }
    const speechSession = params.speechTurn?.loadSession ?? (params.onVisibleText ? sessionId : undefined)
    const response = await fetch(llmUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: (hosted ? hostedHistory(allMessages) : allMessages).map((m) => ({ role: m.role, content: m.content })),
        model: llmModel || undefined,
        sessionId,
        ...(llmModel === 'qwen4:35b-a3b' && speechSession && { speechSession }),
        voice
      }),
      signal: requestSignal,
      // A redirect would pass the conversation on to a host the person was not asked about.
      ...((voice || params.speechTurn || params.onVisibleText || consentApplies()) && { redirect: 'error' as const })
    })

    if (!response.ok || !response.body) {
      setThinking?.(false)
      return { success: false, error: new Error(`Proxy responded ${response.status}`) }
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let complete = false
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
              if (params.onVisibleText) throw Error('Malformed reply')
              continue
            }

            if (requestSignal.aborted || latest() > interrupt) break readStream
            if (event.type === 'chunk' && typeof event.content === 'string' && event.content) {
              const fragment = answer(event.content)
              if (!fragment) continue
              fullResponse += fragment
              if (params.onVisibleText) {
                if (fullResponse.length > 4096) throw Error('Reply too long')
                params.onVisibleText(fragment)
              } else breathHelper(fragment, false)
            } else if (event.type === 'error') {
              setThinking?.(false)
              return { success: false, error: new Error(event.message || 'proxy error') }
            } else if (event.type === 'done') {
              complete = true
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
    if (!fullResponse || (params.onVisibleText && !complete)) {
      setThinking?.(false)
      // A stream that completed without visible speech is not a failed connection.
      // Let the conversation service handle its normal empty-answer recovery.
      return { success: false }
    }
    updateMessages?.(userMessage, fullResponse)
    setThinking?.(false)
    if (!params.onVisibleText) breathHelper(null, true)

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
