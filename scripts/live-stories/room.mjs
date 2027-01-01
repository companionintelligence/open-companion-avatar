// Dedicated native client endpoint. Bind to loopback and never pass a Hub credential to the app.
import { timingSafeEqual } from 'node:crypto'
import { model, pool, verifyRoute } from './turn.mjs'
export const room = Object.freeze({
  id: 'room',
  name: 'June',
  role: 'Companion Intelligence guide in a mixed reality room',
  voice: 'af_heart'
})
export function nativeRoom(headers, secret) {
  if (headers.origin || headers.referer || headers['sec-fetch-site'] || headers['x-companion-room'] !== '1')
    return false
  if (!secret) return !headers.authorization && !headers.forwarded && !headers['x-forwarded-for']
  const supplied = Buffer.from(headers.authorization || '')
  const wanted = Buffer.from('Bearer ' + secret)
  return supplied.length === wanted.length && timingSafeEqual(supplied, wanted)
}

// Start the verified session alongside both speech models. Only an unused,
// recent readiness session can be handed to a client. Never cache a reply.
export function primeRoom(start, now = Date.now) {
  let candidate
  const pending = start().then(
    (session) => {
      candidate = { session, expires: now() + 15_000 }
      return true
    },
    () => false
  )
  return {
    pending,
    take() {
      const current = candidate
      candidate = undefined
      return current && current.expires > now() ? current.session : undefined
    }
  }
}

// A separate request lets capture and ASR continue even when model loading is slow.
// Only a fresh, opted-in session can spend this hint. No transcript or history.
export async function loadRoom(turn, input, signal, expected, request = pool) {
  if (
    !turn?.allowSpeechStart ||
    turn.busy ||
    turn.expires <= Date.now() ||
    input.speechStart !== true ||
    typeof input.session !== 'string' ||
    Object.keys(input).length !== 2
  )
    throw Error('Invalid room start')
  turn.allowSpeechStart = false
  try {
    signal.throwIfAborted()
    let verified = false
    let loaded = false
    for await (const row of request({ session: turn.session, messages: [] }, signal)) {
      if (row.meta && !verified) {
        verifyRoute(row.meta, expected)
        verified = true
      } else {
        if (
          !verified ||
          loaded ||
          row.error ||
          row.model !== model ||
          row.done !== true ||
          row.done_reason !== 'load' ||
          row.message?.content ||
          row.response
        )
          return false
        loaded = true
      }
    }
    return loaded && !signal.aborted
  } catch {
    // A failed hint never retriggers inference. The real reply verifies its own route.
    return false
  }
}
