import { urgentReply } from '../../../packages/core/src/services/llm/config/urgentReply.ts'

export const site = 'https://opencompanion.org'
export const model = 'qwen4:35b-a3b'
export const config = {
  llm: { llm_provider: 'proxy', proxy_url: '/api/chat', proxy_model: model },
  tts: { mode: 'headtts', voice: 'bf_emma' },
  stt: { remote: false }
}
export const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=()'
}
export const reply = (data, status = 200, more = {}) =>
  Response.json(data, { status, headers: { ...headers, ...more } })
export const failed = (status = 400) =>
  reply(
    {
      error:
        status === 401
          ? 'Sign in at /live'
          : status === 429
            ? 'Please wait and try again.'
            : 'Request unavailable.'
    },
    status
  )
export const event = (body) => new TextEncoder().encode('data: ' + JSON.stringify(body) + '\n\n')
export const events = (body) =>
  new Response(body, {
    headers: { ...headers, 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' }
  })
export const sessionName = '__Host-june'
export const loginName = '__Host-june-login'
export const cookie = (name, value, ttl) =>
  name + '=' + value + '; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=' + ttl
export function token(req, name) {
  const list = (req.headers.get('cookie') || '')
    .split(';')
    .map((x) => x.trim())
    .filter((x) => x.startsWith(name + '='))
  if (list.length !== 1) return ''
  const value = list[0].slice(name.length + 1)
  return /^[a-f0-9]{64}$/.test(value) ? value : ''
}
const hex = (b) => Array.from(b, (c) => c.toString(16).padStart(2, '0')).join('')
export const random = () => hex(crypto.getRandomValues(new Uint8Array(32)))
export const digest = async (value) =>
  hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))

export function permitted(profile, allowed) {
  if (
    !profile ||
    profile.email_verified !== true ||
    typeof profile.sub !== 'string' ||
    !profile.sub ||
    typeof profile.email !== 'string' ||
    !/^[^\s,@]+@[^\s,@]+$/.test(profile.email)
  )
    return false
  return (allowed || '')
    .toLowerCase()
    .split(',')
    .map((x) => x.trim())
    .includes(profile.email.toLowerCase())
}
export function sameSite(req) {
  return (
    req.headers.get('origin') === site &&
    ['same-origin', null].includes(req.headers.get('sec-fetch-site')) &&
    /^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '')
  )
}
export async function read(req) {
  const limit = 32768
  if (!req.body || Number(req.headers.get('content-length')) > limit) throw new Error('body')
  const reader = req.body.getReader(),
    buf = new Uint8Array(limit)
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    n += value.length
    if (n > limit) {
      void reader.cancel()
      throw new Error('size')
    }
    buf.set(value, n - value.length)
  }
  const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(0, n)))
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('format')
  return body
}
const prompt =
  'You are June, the AI guide at Bay 07 in the Companion computer history museum. Your visitor may ask about computing, Companion Intelligence or everyday tasks. Speak natural English. Answer directly in four to seven words in your first sentence. End it with a period. Then give one or two short sentences of detail. Keep the whole reply under 45 words. No formatting. Be clear that you are AI. You cannot see the visitor or access devices, files, accounts or memories. Do not claim to take actions. Companion Hub can run via Docker on compatible Macs without purchasing a Core. Companion Memory can search imported notes. Describe possible workflows, never claim access. If unsure, say so.'
export function chat(input) {
  if (!Array.isArray(input?.messages)) return null
  const last = input.messages.at(-1)
  if (
    last?.role !== 'user' ||
    typeof last.content !== 'string' ||
    !last.content.trim() ||
    last.content.length > 1600
  )
    return null
  const safe = urgentReply(last.content)
  if (safe) return { local: safe.response }
  // The browser cannot override policy, inference options, the model or destination.
  const history = []
  let used = prompt.length
  for (const m of input.messages.slice(-11).reverse()) {
    if (m?.role === 'system') continue
    if (!['user', 'assistant'].includes(m?.role) || typeof m.content !== 'string') return null
    if (m.role === 'user' && m !== last && urgentReply(m.content)) break
    used += m.content.length
    if (used > 7300) break
    history.unshift({ role: m.role, content: m.content })
  }
  return { op: 'chat', messages: [{ role: 'system', content: prompt }, ...history] }
}
