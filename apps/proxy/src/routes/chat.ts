import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'

import { resolveConfig } from '../config.js'
import { loadOnly, parseVoice, speechSession, voiceControl } from '../upstreams/speech.js'
import { selectUpstream } from '../upstreams/index.js'
import { preconnectPool } from '../upstreams/poolPreconnect.js'
import type { ChatMessage } from '../upstreams/types.js'

interface ChatBody {
  messages?: ChatMessage[]
  model?: string
  stream?: boolean
  voice?: { action?: unknown; session?: unknown }
  speechSession?: unknown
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

  if (!body || !Array.isArray(body.messages) || (body.messages.length === 0 && body.voice === undefined)) {
    return c.json({ error: 'messages[] is required' }, 400)
  }

  const cfg = resolveConfig()
  const voice = parseVoice(cfg, body.model, body.voice, body.messages)
  if (body.voice !== undefined) {
    c.header('Cache-Control', 'no-store')
    if (body.voice?.action === 'load' && !body.messages.length && body.memory === undefined &&
        /^application\/json(?:;|$)/i.test(c.req.header('content-type') || '')) {
      const session = speechSession(cfg, body.model, body.voice.session)
      if (!session) return c.json({ error: 'Load unavailable' }, 400)
      const loaded = await loadOnly(cfg, session, c.req.raw.signal).catch(() => false)
      return loaded ? c.json({ loaded }) : c.json({ error: 'Load unavailable' }, 503)
    }
    if (!voice || body.memory !== undefined || !/^application\/json(?:;|$)/i.test(c.req.header('content-type') || '')) {
      return c.json({ error: 'Invalid voice request' }, 400)
    }
    if (voice.action !== 'commit') {
      const result = await voiceControl(cfg, voice, body.messages).catch(() => undefined)
      if (result?.error) return c.json(result, 409)
      return result ? c.json(result) : c.json({ error: 'Voice worker unavailable' }, 503)
    }
  }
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
  const loadSession = !body.memory && speechSession(cfg, body.model, body.speechSession)
  const adapter = selectUpstream(cfg, key && (recall || save) ? { key, recall, save } : undefined)

  c.header('Cache-Control', 'no-store')
  c.header('X-Accel-Buffering', 'no')

  return streamSSE(c, async (stream) => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), cfg.requestTimeoutMs)
    // Propagate client disconnect (barge-in / nav away) to the upstream fetch.
    stream.onAbort(() => controller.abort())

    preconnectPool.stop()
    let answered = false
    try {
      for await (const event of adapter.chat(
        {
          messages: body.messages as ChatMessage[], model: body.model, sessionId, turnId,
          ...(voice?.action === 'commit' && { voice }),
          ...(loadSession && { speechSession: loadSession })
        },
        controller.signal
      )) {
        await stream.writeSSE({ data: JSON.stringify(event) })
        if (event.type === 'chunk' && event.content.trim()) answered = true
        if (event.type === 'done' && answered && !controller.signal.aborted) preconnectPool.followUp(cfg)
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
