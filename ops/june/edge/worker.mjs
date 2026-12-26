import {
  site,
  config,
  model,
  headers,
  failed,
  reply,
  token,
  sessionName,
  loginName,
  cookie,
  random,
  digest,
  sameSite,
  read,
  chat,
  event,
  events,
  permitted
} from './policy.mjs'
import { start, profile } from './portal.mjs'
import { page } from './page.mjs'
const paths = [
  '/live',
  '/api/june/host',
  '/api/june/start',
  '/api/june/check',
  '/api/june/logout',
  '/api/chat',
  '/api/health',
  '/api/tts/timed',
  '/config.json'
]
const handshake = '/api/june/host'
const basicError = { type: 'error', message: 'June is unavailable. Please try again.' }
export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    if (url.origin !== site || !paths.includes(url.pathname)) return failed(404)
    if (url.pathname === handshake) {
      const secret = env.JUNE_RELAY_SECRET
      const auth = req.headers.get('authorization') || ''
      if (
        !secret ||
        secret.length < 32 ||
        req.method !== 'GET' ||
        req.headers.get('upgrade')?.toLowerCase() !== 'websocket' ||
        req.headers.has('origin') ||
        !(await equal(auth, 'Bearer ' + secret))
      )
        return failed(403)
    } else if (req.method === 'POST' && !sameSite(req)) return failed(403)
    else if (req.method === 'GET' && url.pathname !== '/live' && (req.headers.get('origin') || site) !== site)
      return failed(403)
    if (url.pathname === '/config.json' && !token(req, sessionName)) return reply({})
    if (url.pathname === '/live' && req.method === 'GET' && !token(req, sessionName)) return page(false)
    if (
      ![handshake, '/api/june/start', '/api/june/check', '/api/june/logout'].includes(url.pathname) &&
      !token(req, sessionName)
    )
      return failed(401)
    try {
      const id = env.GUIDE.idFromName('museum')
      const gateway = env.GUIDE.get(id, { locationHint: 'wnam' })
      return await gateway.fetch(req)
    } catch {
      return failed(503)
    }
  }
}
async function equal(a, b) {
  const hash = (text) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return crypto.subtle.timingSafeEqual(await hash(a), await hash(b))
}

export class June {
  constructor(ctx, env) {
    this.ctx = ctx
    this.env = env
    this.db = ctx.storage
    this.jobs = new Map()
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }
  // Fixed time windows in the single host object. No addresses, emails or transcripts in storage.
  limit(key, max, seconds = 60) {
    const bucket = 'rate:' + key
    return this.db.transactionSync(() => {
      const cur = this.db.kv.get(bucket)
      const row = cur?.end > Date.now() ? cur : { end: Date.now() + seconds * 1000, count: 0 }
      if (row.count >= max) return false
      row.count++
      this.db.kv.put(bucket, row)
      return true
    })
  }
  async schedule() {
    if ((await this.db.getAlarm()) === null) await this.db.setAlarm(Date.now() + 300000)
  }
  async alarm() {
    let again = false
    for (const [key, row] of this.db.kv.list()) {
      if (row.end <= Date.now()) this.db.kv.delete(key)
      else again = true
    }
    if (again) await this.db.setAlarm(Date.now() + 300000)
  }
  async session(req, name) {
    const raw = token(req, name)
    if (!raw) return null
    const key = name + ':' + (await digest(raw))
    const row = this.db.kv.get(key)
    if (!row || row.end <= Date.now()) return null
    return { ...row, key }
  }
  async fetch(req) {
    try {
      return await this.dispatch(req)
    } catch {
      return failed(503)
    }
  }
  async dispatch(req) {
    const path = new URL(req.url).pathname
    if (path === handshake) {
      for (const old of this.ctx.getWebSockets()) {
        old.close(1000, 'replaced')
        this.disconnected(old)
      }
      const [client, host] = Object.values(new WebSocketPair())
      this.ctx.acceptWebSocket(host)
      return new Response(null, { status: 101, webSocket: client })
    }
    if (req.method !== 'GET' && req.method !== 'POST') return failed(405)
    let body
    if (req.method === 'POST') {
      try {
        body = await read(req)
      } catch {
        return failed(400)
      }
    }
    if (path === '/api/june/start' && req.method === 'POST') {
      if (!this.env.JUNE_ACCOUNTS) return failed(503)
      let step = 'admission'
      try {
        await this.schedule()
        const ip = await digest(req.headers.get('cf-connecting-ip') || 'unknown')
        if (!this.limit('starts', 40, 300) || !this.limit(ip, 5, 300)) return failed(429)
        step = 'challenge'
        const { ttl, code, userCode, link, interval } = await start()
        step = 'pending'
        const nonce = random()
        const previous = await this.session(req, loginName)
        if (previous) this.db.kv.delete(previous.key)
        this.db.kv.put(loginName + ':' + (await digest(nonce)), {
          code,
          next: Date.now() + interval * 1000,
          interval,
          end: Date.now() + ttl * 1000
        })
        return reply({ userCode, link, interval, ttl }, 200, { 'Set-Cookie': cookie(loginName, nonce, ttl) })
      } catch (e) {
        return reply(
          {
            error: 'Approval unavailable',
            stage: step,
            reason: e.code === 'portal' ? e.status : e.name === 'TypeError' ? 'transport' : 'unavailable'
          },
          503
        )
      }
    }
    if (path === '/api/june/check' && req.method === 'POST') {
      const grant = await this.session(req, loginName)
      if (!grant) return failed(401)
      if (grant.next > Date.now()) return reply({ pending: true, interval: grant.interval }, 202)
      grant.next = Date.now() + Math.max(20000, grant.interval * 1000)
      this.db.kv.put(grant.key, grant)
      const info = await profile(grant.code)
      if (!this.db.kv.get(grant.key) || grant.end <= Date.now()) return failed(401)
      if (info.pending) {
        grant.interval += info.delay
        grant.next = Date.now() + grant.interval * 1000
        this.db.kv.put(grant.key, grant)
        return reply({ pending: true, interval: grant.interval }, 202)
      }
      this.db.kv.delete(grant.key)
      if (!permitted(info.person, this.env.JUNE_ACCOUNTS) || !(info.ttl > 0)) return failed(403)
      const previous = await this.session(req, sessionName)
      if (previous) this.db.kv.delete(previous.key)
      const nonce = random()
      const sessionKey = sessionName + ':' + (await digest(nonce))
      this.db.kv.put(sessionKey, {
        end: Date.now() + 1000 * info.ttl,
        user: await digest(info.person.sub),
        policy: await digest(this.env.JUNE_ACCOUNTS)
      })
      const result = reply({ ready: true })
      result.headers.append('Set-Cookie', cookie(sessionName, nonce, info.ttl))
      result.headers.append('Set-Cookie', cookie(loginName, '', 0))
      return result
    }
    const session = await this.session(req, sessionName)
    if (path === '/api/june/logout' && req.method === 'POST') {
      const pending = await this.session(req, loginName)
      if (pending) this.db.kv.delete(pending.key)
      if (session) {
        this.db.kv.delete(session.key)
        for (const job of this.jobs.values()) if (job.session === session.key) job.stop(401)
      }
      const response = reply({ signedOut: true })
      for (const key of [sessionName, loginName]) response.headers.append('Set-Cookie', cookie(key, '', 0))
      return response
    }
    const active =
      session && this.env.JUNE_ACCOUNTS && session.policy === (await digest(this.env.JUNE_ACCOUNTS))
    if (path === '/live' && req.method === 'GET') return page(!!active)
    if (path === '/config.json' && req.method === 'GET') return reply(active ? config : {})
    if (!active) return failed(401)
    if (path === '/api/health' && req.method === 'GET') {
      if (!this.limit('health' + session.user, 30)) return failed(429)
      return this.run({ op: 'health' }, session.key, req.signal)
    }
    if (req.method !== 'POST') return failed(405)
    if (path === '/api/chat') {
      if (!this.limit('chat' + session.user, 12) || !this.limit('chat', 24)) return failed(429)
      const data = chat(body)
      if (!data) return failed(400)
      if (data.local)
        return events(
          new Blob([event({ type: 'chunk', content: data.local }), event({ type: 'done' })]).stream()
        )
      return this.run(data, session.key, req.signal)
    }
    if (path === '/api/tts/timed') {
      if (!this.limit('tts' + session.user, 48) || !this.limit('tts', 96)) return failed(429)
      if (typeof body.text !== 'string' || body.text.length > 320 || !body.text.trim()) return failed(400)
      return this.run({ op: 'tts', text: body.text.trim() }, session.key, req.signal)
    }
    return failed(404)
  }
  run(msg, session, signal) {
    const host = this.ctx.getWebSockets().find((s) => s.readyState === 1)
    if (!host) return failed(503)
    if (this.jobs.size >= 5) return failed(429)
    const id = crypto.randomUUID()
    return new Promise((resolve) => {
      let output,
        bytes = 0
      const finish = () => {
        clearTimeout(timer)
        this.jobs.delete(id)
        signal.removeEventListener('abort', aborted)
      }
      const stop = (status = 503) => {
        if (!this.jobs.has(id)) return
        finish()
        try {
          host.send(JSON.stringify({ id, op: 'cancel' }))
        } catch {}
        if (output) {
          try {
            output.enqueue(event(basicError))
            output.close()
          } catch {}
        } else resolve(failed(status))
      }
      const aborted = () => stop(408)
      const timer = setTimeout(stop, msg.op === 'health' ? 4000 : 25000)
      const accept = (row) => {
        if (row.type === 'error') return stop([429, 502, 503].includes(row.status) ? row.status : 503)
        if (msg.op === 'chat' && row.type === 'chunk' && typeof row.content === 'string') {
          if ((bytes += row.content.length) > 8192) return stop()
          if (!output)
            resolve(
              events(
                new ReadableStream({
                  start(c) {
                    output = c
                  },
                  cancel: aborted
                })
              )
            )
          output.enqueue(event({ type: 'chunk', content: row.content }))
          return
        }
        if (msg.op === 'chat' && row.type === 'done' && output) {
          output.enqueue(event({ type: 'done' }))
          output.close()
        } else if (msg.op === 'health' && row.type === 'health' && row.ready === true) {
          resolve(
            reply({
              status: 'ok',
              upstream: 'ollama',
              model,
              reachable: true,
              memory: { configured: false, reachable: false },
              tts: { upstream: 'headtts', model: 'Kokoro', voice: 'bf_emma', reachable: true }
            })
          )
        } else if (
          msg.op === 'tts' &&
          row.type === 'speech' &&
          row.audioBase64?.startsWith('UklG') &&
          row.timings
        ) {
          resolve(reply({ audio: row.audioBase64, contentType: 'audio/wav', timings: row.timings }))
        } else return stop(502)
        finish()
      }
      this.jobs.set(id, { accept, stop, session, host })
      if (signal.aborted) return aborted()
      signal.addEventListener('abort', aborted, { once: true })
      try {
        host.send(JSON.stringify({ id, ...msg }))
      } catch {
        stop()
      }
    })
  }
  webSocketMessage(ws, data) {
    if (typeof data !== 'string' || data.length > 6 * 1024 * 1024) return ws.close(1009, 'size')
    let job
    try {
      const row = JSON.parse(data)
      job = this.jobs.get(row.id)
      if (job?.host === ws) job.accept(row)
    } catch {
      job?.stop(502)
    }
  }
  disconnected(ws) {
    for (const job of this.jobs.values()) if (job.host === ws) job.stop()
  }
  webSocketClose(ws) {
    this.disconnected(ws)
  }
  webSocketError(ws) {
    this.disconnected(ws)
  }
}
