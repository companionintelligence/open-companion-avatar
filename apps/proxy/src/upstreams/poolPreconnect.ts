import type { ResolvedConfig } from '../config.js'
import { generationKind } from './index.js'

const POOL = '/api/inference/pool'
const PROBE_LIMIT_MS = 1200
const QUIET_MS = 2000
const FOLLOW_UP_MS = 3000
const FOLLOW_UP_COUNT = 8
const MAX_REPLY_BYTES = 4096

/** Derive only from the configured generation endpoint, never a browser field or a redirect. */
function identifyUrl(cfg: ResolvedConfig): string | undefined {
  const kind = generationKind(cfg)
  if (kind !== 'openai' && kind !== 'ollama') return
  if (kind === 'openai' && !cfg.openaiApiKey) return
  const base = kind === 'openai' ? cfg.openaiUrl : cfg.ollamaUrl
  const endpoint = new URL(base)
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || /[?#]/.test(base)) return
  if (endpoint.pathname !== (kind === 'openai' ? POOL + '/v1' : POOL)) return
  return endpoint.origin + POOL + '/identify'
}

type Probe = { url: string; timeout: number }

// Keep the timer free of request data, credentials and the rest of the proxy configuration.
function target(cfg: ResolvedConfig): Probe | undefined {
  if (process.env.APP_PRECONNECT_HUB_POOL !== 'true') return
  if (!Number.isSafeInteger(cfg.requestTimeoutMs) || cfg.requestTimeoutMs <= 0) return
  try {
    const url = identifyUrl(cfg)
    if (url) return { url, timeout: Math.min(cfg.requestTimeoutMs, PROBE_LIMIT_MS) }
  } catch {
    // Malformed configuration must not interrupt chat or speech recognition.
  }
}

/** Read at most 4 KiB. Only an actual Hub marker can extend a follow-up window. */
async function isHub(response: Response): Promise<boolean> {
  if (!response.body) return false
  const reader = response.body.getReader()
  try {
    if (!response.ok || Number(response.headers.get('content-length')) > MAX_REPLY_BYTES) {
      await reader.cancel()
      return false
    }
    const buffer = new Uint8Array(MAX_REPLY_BYTES)
    let size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (size + value.byteLength > buffer.length) {
        await reader.cancel()
        return false
      }
      buffer.set(value, size)
      size += value.byteLength
    }
    const marker = JSON.parse(new TextDecoder().decode(buffer.subarray(0, size)))
    return marker?.isCiHub === true && Number.isSafeInteger(marker.poolProtocol) && marker.poolProtocol > 0
  } finally {
    reader.releaseLock()
  }
}

/**
 * A credential-free GET on the same fetch pool as chat. A single process-wide
 * schedule covers concurrent conversations. No engine call, session or replay.
 */
export function createPoolPreconnector() {
  let busy = false
  let nextAt = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let idle: AbortController | undefined

  function stop() {
    clearTimeout(timer)
    timer = undefined
    idle?.abort()
    idle = undefined
  }

  async function probe(to: Probe, signal: AbortSignal): Promise<boolean> {
    if (process.env.APP_PRECONNECT_HUB_POOL !== 'true' || signal.aborted || busy || performance.now() < nextAt) return false
    busy = true
    try {
      nextAt = performance.now() + QUIET_MS
      const response = await fetch(to.url, {
        method: 'GET',
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(to.timeout)])
      })
      return await isHub(response)
    } catch {
      return false
    } finally {
      busy = false
    }
  }

  function schedule(to: Probe, signal: AbortSignal, until: number, left: number) {
    timer = setTimeout(async () => {
      if (signal.aborted || performance.now() >= until || !(await probe(to, signal))) return
      if (left > 1 && !signal.aborted) schedule(to, signal, until, left - 1)
    }, FOLLOW_UP_MS)
    timer.unref?.()
  }

  function followUp(cfg: ResolvedConfig) {
    stop()
    const to = target(cfg)
    if (!to) return
    idle = new AbortController()
    schedule(to, idle.signal, performance.now() + (FOLLOW_UP_COUNT + 1) * FOLLOW_UP_MS, FOLLOW_UP_COUNT)
  }

  async function preconnect(cfg: ResolvedConfig, signal: AbortSignal): Promise<void> {
    stop()
    const to = target(cfg)
    if (to) await probe(to, signal)
  }

  return Object.assign(preconnect, { followUp, stop })
}

export const preconnectPool = createPoolPreconnector()
