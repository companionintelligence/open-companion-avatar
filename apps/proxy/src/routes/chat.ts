import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'

import { resolveConfig } from '../config.js'
import { selectUpstream } from '../upstreams/index.js'
import type { ChatMessage } from '../upstreams/types.js'

interface ChatBody {
  messages?: ChatMessage[]
  model?: string
  stream?: boolean
  sessionId?: unknown
  memory?: { recall?: boolean; save?: boolean; turnId?: unknown }
}

/** The browser's conversation id, if it is one: it ends up in Companion Memory, so nothing long or odd passes. */
function conversationId(value: unknown): string | undefined {
  return typeof value === 'string' && /^[\w-]{1,128}$/.test(value) ? value : undefined
}

export const chatRoutes = new Hono()

/**
 * POST /api/chat — provider-agnostic streaming chat.
 *
 * Streams normalized SSE events: {"type":"chunk","content"} … {"type":"done"}
 * (or {"type":"error","message"}). Anti-buffering headers are set so nginx and
 * the browser deliver each breath as it arrives.
 */
chatRoutes.post('/chat', async (c) => {
  let body: ChatBody
  try {
    body = await c.req.json<ChatBody>()
  } catch {
    return c.json({ error: 'invalid JSON body' }, 400)
  }

  if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
    return c.json({ error: 'messages[] is required' }, 400)
  }

  const cfg = resolveConfig()
  // Neither a browser conversation id nor an installed app key identifies a person.
  const key = c.req.header('X-Memory-Api-Key')?.trim()
  const recall = body.memory?.recall === true
  const save = body.memory?.save === true
  const turnId = conversationId(body.memory?.turnId)
  const sessionId = conversationId(body.sessionId)
  if (recall || save) {
    if (!key || !/^[!-~]{1,512}$/.test(key) || key.includes(','))
      return c.json({ error: 'Memory credential required' }, 401)
    if (!cfg.ciServerUrl) return c.json({ error: 'Memory is unavailable' }, 503)
    if (save && (!turnId || !sessionId)) return c.json({ error: 'sessionId and memory.turnId required to save' }, 400)
  }
  const adapter = selectUpstream(cfg, key && (recall || save) ? { key, recall, save } : undefined)

  c.header('Cache-Control', 'no-store')
  c.header('X-Accel-Buffering', 'no')

  return streamSSE(c, async (stream) => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), cfg.requestTimeoutMs)
    // Propagate client disconnect (barge-in / nav away) to the upstream fetch.
    stream.onAbort(() => controller.abort())

    try {
      for await (const event of adapter.chat(
        { messages: body.messages as ChatMessage[], model: body.model, sessionId, turnId },
        controller.signal
      )) {
        await stream.writeSSE({ data: JSON.stringify(event) })
        if (event.type === 'done' || event.type === 'error') break
      }
    } catch (err) {
      await stream.writeSSE({
        data: JSON.stringify({ type: 'error', message: (err as Error).message ?? String(err) })
      })
    } finally {
      clearTimeout(timeout)
    }
  })
})
