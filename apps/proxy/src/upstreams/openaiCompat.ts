import { selectiveModel, selectiveResponseLimit } from './speech.js'
import type { ResolvedConfig } from '../config.js'
import { type ChatEvent, type ChatRequest, type UpstreamAdapter, readLines } from './types.js'

/** One OpenAI-style Chat Completions endpoint: the base URL that `/chat/completions` is added to, and its bearer token. */
export interface ChatCompletionsEndpoint {
  /** Named in error messages. */
  name: string
  /** Base URL, including any `/v1` prefix. */
  baseUrl: string
  /** Sent as `Authorization: Bearer <bearerToken>`. */
  bearerToken: string
  /** Used when a request names no model. */
  defaultModel: string
}

/** One SSE data object from a Chat Completions stream. */
interface StreamLine {
  choices?: { delta?: { content?: string }; finish_reason?: string | null }[]
  error?: unknown
}

/**
 * Stream one turn from an OpenAI-style Chat Completions endpoint (OpenAI, vLLM, Lemonade, AIAvatarKit, ...). These stream
 * SSE lines `data: { choices: [{ delta: { content } }] }` terminated by `data: [DONE]`. A line that carries an `error`
 * object ends the turn with a fixed message: the upstream's own text is never copied out.
 */
export async function* streamChatCompletions(
  endpoint: ChatCompletionsEndpoint,
  req: ChatRequest,
  signal: AbortSignal
): AsyncGenerator<ChatEvent> {
  const model = req.model || endpoint.defaultModel
  const selective = endpoint.name === 'openai' && endpoint.defaultModel === selectiveModel && model === selectiveModel
  let res: Response
  try {
    res = await fetch(`${endpoint.baseUrl}/chat/completions`, {
      method: 'POST',
      // A 307 or 308 would forward the transcript to a different destination.
      redirect: 'error',
      headers: {
        ...((req.voice || req.speechSession) && { 'X-Hub-Pool-Session': req.voice?.session ?? req.speechSession! }),
        'content-type': 'application/json',
        authorization: `Bearer ${endpoint.bearerToken}`
      },
      body: JSON.stringify({
        model,
        messages: req.messages,
        ...((req.voice || selective) && { max_tokens: selectiveResponseLimit() }),
        ...(req.voice && {
          temperature: 0, stream_options: { include_usage: true },
          ci_voice: { action: 'commit', ticket: req.voice.ticket }
        }),
        stream: true
      }),
      signal
    })
  } catch (err) {
    yield { type: 'error', message: `${endpoint.name} request failed: ${(err as Error).message}` }
    return
  }

  if (!res.ok || !res.body) {
    yield { type: 'error', message: `${endpoint.name} responded ${res.status}` }
    return
  }

  // Honor the actual event terminator. A clean EOF after a partial answer must never trigger a save.
  const incomplete = { type: 'error', message: endpoint.name + ' response incomplete' } as const
  let damaged = false
  for await (const line of readLines(res.body)) {
    const trimmed = line.trim()
    if (!trimmed || !trimmed.startsWith('data:')) continue
    const data = trimmed.slice(5).trim()
    if (data === '[DONE]') {
      yield damaged ? incomplete : { type: 'done' }
      return
    }
    let obj: StreamLine | null
    try {
      obj = JSON.parse(data) as StreamLine | null
    } catch {
      damaged = true
      continue
    }
    if (!obj || typeof obj !== 'object') {
      damaged = true
      continue
    }
    if (obj.error) {
      yield { type: 'error', message: `${endpoint.name} reported an error` }
      return
    }
    if (!Array.isArray(obj.choices)) {
      damaged = true
      continue
    }
    // Empty choices can carry usage totals after the final text delta.
    const choice = obj.choices[0]
    if (choice?.finish_reason != null && choice.finish_reason !== 'stop') damaged = true
    const content = choice?.delta?.content
    if (content != null && typeof content !== 'string') damaged = true
    else if (content) yield { type: 'chunk', content }
  }
  yield incomplete
}

/** The OpenAI API, or any server that speaks its Chat Completions. */
export function createOpenAIAdapter(cfg: ResolvedConfig): UpstreamAdapter {
  const endpoint: ChatCompletionsEndpoint = {
    name: 'openai',
    baseUrl: cfg.openaiUrl,
    bearerToken: cfg.openaiApiKey,
    defaultModel: cfg.openaiModel
  }
  return {
    name: 'openai',
    chat: (req, signal) => streamChatCompletions(endpoint, req, signal),

    async health() {
      return {
        ok: Boolean(cfg.openaiApiKey),
        detail: cfg.openaiApiKey ? 'openai key present' : 'openai key missing'
      }
    }
  }
}
