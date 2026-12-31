import { Hono } from 'hono'

import { resolveConfig } from '../config.js'
import { selectTtsUpstream } from '../upstreams/cosyvoice.js'
import { isTimedAdapter } from '../upstreams/headtts.js'
import { takeMotion } from './faceMotion.js'
import { TIMED_PCM, timedPcmStream } from './timedPcm.js'

interface TtsBody {
  text?: string
  voice?: string
  format?: string
}

export const ttsRoutes = new Hono()

// A raw PCM upstream supplies no sample clock. Only opt in for a known
// mono, signed little-endian service, and never for legacy MP3 clients.
const STREAM_PCM = 'audio/vnd.ci.stream-pcm'
function negotiatedRate(accept: string, format?: string) {
  if (format && format !== 'mp3') return
  if (!accept.split(',').some(item => item.trim().toLowerCase() === STREAM_PCM)) return
  const rate = Number(process.env.APP_TTS_PCM_RATE)
  if (Number.isInteger(rate) && rate >= 8000 && rate <= 48000) return rate
}

/**
 * POST /api/tts — provider-agnostic streaming text-to-speech.
 *
 * Accepts `{ text, voice?, format? }` and streams the synthesized audio back as
 * chunked binary (Content-Type matches the requested format, e.g. audio/mpeg).
 * Mirrors /api/chat: a runtime-configured upstream (CosyVoice2 by default), the
 * same anti-buffering headers so nginx forwards each audio chunk as it arrives,
 * and client-disconnect propagation to abort the upstream fetch (barge-in).
 */
ttsRoutes.post('/tts', async (c) => {
  let body: TtsBody
  try {
    body = await c.req.json<TtsBody>()
  } catch {
    return c.json({ error: 'invalid JSON body' }, 400)
  }

  const text = typeof body?.text === 'string' ? body.text.trim() : ''
  if (!text) {
    return c.json({ error: 'text is required' }, 400)
  }

  if (c.req.raw.signal.aborted) return c.json({ error: 'cancelled' }, 408)
  const cfg = resolveConfig()
  const adapter = selectTtsUpstream(cfg)

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), cfg.requestTimeoutMs)
  // Propagate client disconnect (barge-in / nav away) to the upstream fetch.
  c.req.raw.signal.addEventListener('abort', () => controller.abort())

  const accept = c.req.header('Accept') ?? ''
  const rate = !isTimedAdapter(adapter) && negotiatedRate(accept, body.format)
  c.header('Cache-Control', 'no-store')
  c.header('Vary', 'Accept')
  c.header('X-Accel-Buffering', 'no')
  let audio
  try {
    // Preserve existing timing data when the Marketplace voice backend
    // supports it. No second synthesis or facial worker on this endpoint.
    if (isTimedAdapter(adapter) && (!body.format || body.format === 'mp3') &&
        accept.split(',').some(item => item.trim().toLowerCase() === TIMED_PCM)) {
      const result = await adapter.speakTimed({ text, voice: body.voice, format: 'wav' }, controller.signal)
      clearTimeout(timeout)
      const pcm = timedPcmStream(result, TIMED_PCM)
      c.header('Content-Type', pcm ? TIMED_PCM : result.contentType)
      return c.body(pcm ?? new Uint8Array(Buffer.from(result.audioBase64, 'base64')))
    }
    audio = await adapter.speak(
      { text, voice: body.voice, format: rate ? 'pcm' : body.format },
      controller.signal
    )
  } catch (err) {
    clearTimeout(timeout)
    return c.json({ error: (err as Error).message ?? String(err) }, 502)
  }

  let type = audio.contentType
  if (rate && /^audio\/pcm(?:;|$)/i.test(type)) {
    const params = type.toLowerCase().split(';').slice(1).map(value => value.trim())
    if (params.some(value => value !== 'rate=' + rate && value !== 'channels=1')) {
      clearTimeout(timeout)
      controller.abort()
      void audio.body.cancel().catch(() => {})
      return c.json({ error: 'Incompatible streaming speech format' }, 502)
    }
    type = STREAM_PCM + ';rate=' + rate
  }
  c.header('Content-Type', type)

  // Pull only when the client drains a packet. Cancel the active reader,
  // because cancelling a locked source directly rejects with TypeError.
  const reader = audio.body.getReader()
  const monitored = new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      try {
        const { done, value } = await reader.read()
        if (!done) return ctrl.enqueue(value)
        ctrl.close()
      } catch (err) {
        ctrl.error(err)
      }
      clearTimeout(timeout)
      reader.releaseLock()
    },
    async cancel(reason) {
      clearTimeout(timeout)
      controller.abort()
      await reader.cancel(reason).catch(() => {})
      reader.releaseLock()
    }
  })

  return c.body(monitored)
})

/**
 * POST /api/tts/timed — synthesized audio WITH word and viseme timings.
 *
 * The whole point of this route is the timing channel: without it the browser is
 * left inferring mouth shapes from the spectrum, which cannot place a bilabial
 * closure or tell a /t/ from a /d/. With it, the client schedules real phonetic
 * shapes against the engine's own clock.
 *
 * Defaults to JSON. A client that explicitly accepts the timed PCM format
 * can read the metadata line and signed little-endian samples directly.
 * The upstream still completes the whole phrase before sending audio.
 *
 * 501 when the configured upstream cannot report timings, so the client can fall
 * back to the acoustic tier deliberately instead of guessing from a 404.
 */
ttsRoutes.post('/tts/timed', async (c) => {
  c.header('Cache-Control', 'no-store')
  c.header('Vary', 'Accept', { append: true })
  let body: TtsBody
  try {
    body = await c.req.json<TtsBody>()
  } catch {
    return c.json({ error: 'invalid JSON body' }, 400)
  }

  const text = typeof body?.text === 'string' ? body.text.trim() : ''
  if (!text) return c.json({ error: 'text is required' }, 400)

  if (c.req.raw.signal.aborted) return c.json({ error: 'cancelled' }, 408)
  const cfg = resolveConfig()
  const adapter = selectTtsUpstream(cfg)
  if (!isTimedAdapter(adapter)) {
    return c.json(
      { error: `TTS upstream "${adapter.name}" does not report timings`, upstream: adapter.name },
      501
    )
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), cfg.requestTimeoutMs)
  c.req.raw.signal.addEventListener('abort', () => controller.abort())

  try {
    const result = await adapter.speakTimed(
      { text, voice: body.voice, format: body.format },
      controller.signal
    )
    const stream = timedPcmStream(result, c.req.header('Accept'))
    if (stream) {
      c.header('Content-Type', TIMED_PCM)
      c.header('X-Accel-Buffering', 'no')
      return c.body(stream)
    }
    return c.json({
      audio: result.audioBase64,
      contentType: result.contentType,
      timings: result.timings
    })
  } catch (err) {
    return c.json({ error: (err as Error).message ?? String(err) }, 502)
  } finally {
    clearTimeout(timeout)
  }
})

// Same-origin, one-use track with a short lifetime. No audio is returned here.
ttsRoutes.get('/tts/face/:id', (c) => {
  c.header('Cache-Control', 'no-store')
  const site = c.req.header('Sec-Fetch-Site')
  if (site && site !== 'same-origin') return c.notFound()
  const track = takeMotion(c.req.param('id'))
  if (!track) return c.notFound()
  c.header('Content-Type', 'application/octet-stream')
  c.header('Content-Length', String(track.size))
  c.header('X-Accel-Buffering', 'no')
  return c.body(track.stream)
})
