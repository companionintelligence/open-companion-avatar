import type { ResolvedConfig } from '../config.js'
import { selectiveModel } from './speech.js'
import { selectGeneration } from './index.js'
import type { ChatEvent, ChatMessage, ChatRequest, UpstreamAdapter } from './types.js'

// Bound to one server-side request. Never forward credentials to a generation provider.
export interface MemoryAccess {
  key: string
  recall: boolean
  save: boolean
}

interface RecallResponse {
  block?: string
  resultCount?: number
}

interface ContextResponse {
  block?: string
}

const PROBE_TIMEOUT_MS = 5_000

/** A Memory gateway serves its web app, not the API, at every path outside `/api/`. */
const GATEWAY_HINT = ' (behind a Memory gateway, APP_CISERVER_URL ends in /api)'

/** What to check when Memory, or the gateway in front of it, answers a status that a wrong setup produces. */
function statusHint(status: number): string {
  if (status === 401) return ' (check the personal Memory key)'
  if (status === 403) return ' (the key needs the memory scope, and write access to save)'
  if (status === 404 || status === 405) return GATEWAY_HINT
  return ''
}

/**
 * Why a request threw, safe to log. Fetch errors can quote the request: an invalid header value (the key) or a URL
 * with a password in it. Both are taken out.
 */
function failureReason(err: unknown, key?: string): string {
  const error = err as Partial<Error> & { cause?: { code?: string } }
  let text = String(error?.message ?? err)
  if (error?.cause?.code) text += ` (${error.cause.code})`
  if (key) text = text.split(key).join('<key>')
  return text.replace(/\/\/[^/@\s]*@/g, '//').replace(/\s+/g, ' ')
}

/**
 * One line for a memory call that failed: the route and what came back, never what was sent or answered. The
 * companion keeps talking without its memory, so this line is how anyone learns that nothing is being saved.
 */
function warnMemory(route: string, what: string): void {
  console.warn(`[proxy] memory: ${route} ${what}`)
}

/**
 * Whether Memory would work: the URL reaches its API, and it accepts a caller-supplied key if provided. Nothing is written, so a read-only
 * key passes here; the warning on its refused save is what shows it.
 */
export async function probeMemory(cfg: ResolvedConfig, credential?: string): Promise<{ ok: boolean; detail: string }> {
  const signal = AbortSignal.timeout(PROBE_TIMEOUT_MS)
  try {
    const health = await fetch(`${cfg.ciServerUrl}/health`, { signal, redirect: 'error' })
    if (!health.ok) return { ok: false, detail: `Memory answered ${health.status}${statusHint(health.status)}` }
    const isApi = await health.json().then(
      () => true,
      () => false
    )
    if (!isApi) return { ok: false, detail: `The URL answered something other than Memory's API${GATEWAY_HINT}` }
    if (!credential) return { ok: true, detail: 'Memory answered. Chat access requires a personal key.' }

    const key = await fetch(`${cfg.ciServerUrl}/keys/check`, {
      headers: { 'x-api-key': credential },
      redirect: 'error',
      signal
    })
    if (key.status === 204) return { ok: true, detail: 'Memory answered and accepted the key' }
    // A Memory from before the check existed: what the key can do shows only when it is used.
    if (key.status === 404) return { ok: true, detail: 'Memory answered; this version cannot check the key' }
    return { ok: false, detail: `Memory answered ${key.status} to the key check${statusHint(key.status)}` }
  } catch (err) {
    return { ok: false, detail: `Memory unreachable: ${failureReason(err, credential)}` }
  }
}

export function createCiServerAdapter(
  cfg: ResolvedConfig,
  access: MemoryAccess,
  generation: UpstreamAdapter = selectGeneration(cfg)
): UpstreamAdapter {
  const base = cfg.ciServerUrl
  const headers = {
    'content-type': 'application/json',
    'x-api-key': access.key
  }

  /**
   * Call a `/memory` route. Null when it fails: memory is an ENHANCEMENT, and a companion that answers without its
   * notes is far better than one that refuses to answer because the notes are down.
   */
  const memoryCall = async <T>(
    method: 'GET' | 'POST',
    path: string,
    body: unknown,
    signal: AbortSignal
  ): Promise<T | null> => {
    const route = `${method} ${path}`
    try {
      const res = await fetch(`${base}${path}`, {
        method,
        headers,
        redirect: 'error',
        cache: 'no-store',
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal
      })
      if (!res.ok) {
        warnMemory(route, `answered ${res.status}${statusHint(res.status)}`)
        return null
      }
      try {
        return (await res.json()) as T
      } catch {
        if (!signal.aborted) {
          const type = res.headers.get('content-type') ?? 'no content type'
          warnMemory(route, `answered ${res.status} with ${type}, not JSON${GATEWAY_HINT}`)
        }
        return null
      }
    } catch (err) {
      // A barge-in or hang-up aborts the lookups on purpose; that is not a memory failure.
      if (!signal.aborted) warnMemory(route, `failed: ${failureReason(err, access.key)}`)
      return null
    }
  }

  const loadContextBlock = async (signal: AbortSignal): Promise<string> => {
    // Recheck even within one conversation. The grant may have been revoked.
    const payload = await memoryCall<ContextResponse>('GET', '/memory/context', undefined, signal)
    return payload?.block?.trim() ?? ''
  }

  const recall = async (query: string, signal: AbortSignal): Promise<string> => {
    if (!query.trim()) return ''
    const payload = await memoryCall<RecallResponse>(
      'POST',
      '/memory/recall',
      { query, maxResults: cfg.memoryMaxResults },
      signal
    )
    return payload?.block?.trim() ?? ''
  }

  const persistTurn = async (req: ChatRequest, reply: string, signal: AbortSignal): Promise<boolean> => {
    const { sessionId, turnId } = req
    const lastUser = [...req.messages].reverse().find((m) => m.role === 'user')
    if (!sessionId || !turnId || !lastUser?.content.trim() || !reply.trim()) return false
    const messages = [
      { role: 'user', content: lastUser.content, messageId: turnId + '-user' },
      { role: 'assistant', content: reply, messageId: turnId + '-assistant' }
    ]
    // A lost acknowledgment may have committed either or both lines. Retry the same
    // payload once. A rejected credential must never be retried with a different key.
    const body = JSON.stringify({ platform: 'spatial-companion', sessionId, messages })
    for (let attempt = 0; attempt < 2 && !signal.aborted; attempt++) {
      try {
        const response = await fetch(base + '/memory/turn', {
          method: 'POST',
          headers,
          body,
          redirect: 'error',
          cache: 'no-store',
          signal: AbortSignal.any([signal, AbortSignal.timeout(PROBE_TIMEOUT_MS)])
        })
        if (!response.ok) {
          if (response.status >= 500 && !attempt) continue
          warnMemory('POST /memory/turn', 'answered ' + response.status + statusHint(response.status))
          return false
        }
        const { created, skipped = 0 } = (await response.json()) as { created: number; skipped?: number }
        return (
          Number.isInteger(created) &&
          created >= 0 &&
          Number.isInteger(skipped) &&
          skipped >= 0 &&
          created + skipped === messages.length
        )
      } catch {
        if (attempt && !signal.aborted) warnMemory('POST /memory/turn', 'no receipt')
      }
    }
    return false
  }

  return {
    name: 'ci-server',

    async *chat(req: ChatRequest, signal: AbortSignal): AsyncGenerator<ChatEvent> {
      const lastUser = [...req.messages].reverse().find((m) => m.role === 'user')
      const [contextBlock, recallBlock] = access.recall
        ? await Promise.all([loadContextBlock(signal), recall(lastUser?.content ?? '', signal)])
        : ['', '']

      const memoryBlocks = [contextBlock, recallBlock].filter(Boolean)
      let augmented = req.messages
      if (memoryBlocks.length) {
        const context = `What you remember about the person you are talking to:\n\n${memoryBlocks.join('\n\n')}`
        // The selective worker has a single system slot. Preserve the original
        // instructions last, and never write recalled data back to the caller.
        const singleSystem = generation.name === 'openai' && cfg.openaiModel === selectiveModel &&
          (!req.model || req.model === selectiveModel) && req.messages[0]?.role === 'system'
        const prefix: ChatMessage = { role: 'system', content: singleSystem
          ? `${context}\n\n${req.messages[0].content}` : context }
        augmented = [prefix, ...req.messages.slice(singleSystem ? 1 : 0)]
      }

      let reply = ''
      for await (const event of generation.chat({ ...req, messages: augmented }, signal)) {
        if (event.type === 'chunk') reply += event.content
        if (event.type === 'done' && access.save) {
          const memorySaved = await persistTurn(req, reply, signal)
          yield { type: 'done', memorySaved }
          return
        }
        yield event
      }
    },

    // Chat works whenever the generator does. Memory has its own probe, `probeMemory`.
    health: () => generation.health()
  }
}
