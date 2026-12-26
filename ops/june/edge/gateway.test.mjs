import { test } from 'node:test'
import assert from 'node:assert/strict'
import gateway, { June } from './worker.mjs'
import { profile } from './portal.mjs'
import {
  site,
  model,
  sessionName,
  loginName,
  token,
  permitted,
  digest,
  chat,
  read,
  random
} from './policy.mjs'

const email = 'guest@example.test'
const payload = { messages: [{ role: 'user', content: 'What was a tape drive?' }] }
const request = (url, opts = {}) => new Request(site + url, opts)
const post = (path, data = {}, cookie = '', origin = site) =>
  request(path, {
    method: 'POST',
    headers: { origin, cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  })

function simulate() {
  const kv = new Map(),
    sent = []
  kv.put = kv.set
  kv.list = () => new Map(kv)
  const socket = {
    readyState: 1,
    send(m) {
      sent.push(JSON.parse(m))
      this.onSend?.()
    }
  }
  const storage = { kv, transactionSync: (fn) => fn(), getAlarm: async () => null, setAlarm: async () => {} }
  globalThis.WebSocketRequestResponsePair = class {}
  const env = { JUNE_ACCOUNTS: email }
  const instance = new June({ storage, setWebSocketAutoResponse() {}, getWebSockets: () => [socket] }, env)
  env.GUIDE = { get: () => instance, idFromName: () => 1 }
  const send = (req) => gateway.fetch(req, env)
  return { instance, kv, env, socket, sent, send }
}
async function signed() {
  const x = simulate(),
    value = random()
  const record = sessionName + ':' + (await digest(value))
  x.kv.put(record, { end: Date.now() + 50000, user: 'user', policy: await digest(email) })
  return { ...x, record, header: sessionName + '=' + value }
}
test('ordinary visitors never have a configured shared proxy', async () => {
  const { send } = simulate()
  assert.deepEqual(await (await send(request('/config.json'))).json(), {})
  for (const path of ['/api/chat', '/api/tts/timed', '/api/health'])
    assert.equal((await send(post(path))).status, 401)
  assert.equal((await send(request('/api/june/host'))).status, 403)
  assert.equal((await send(request('/api/unrelated'))).status, 404)
  assert.equal((await send(new Request('https://untrusted.invalid/live'))).status, 404)
  const page = await send(request('/live'))
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  assert.equal(page.headers.get('cache-control'), 'private, no-store')
  assert.equal(page.headers.get('referrer-policy'), 'same-origin')
  assert(!(await page.text()).includes(email))
})
test('a verified email and an explicit invitation are both required', () => {
  const user = { email, sub: 'abc', email_verified: true }
  assert(permitted(user, email.toUpperCase()))
  for (const patch of [
    { email_verified: false },
    { sub: '' },
    { email: 'other@test.invalid' },
    { email_verified: undefined }
  ])
    assert(!permitted({ ...user, ...patch }, email))
  assert(!permitted(user, '*'))
  assert(!permitted(user))
})
test('cross-site POST, spoofed hosts and oversized requests fail closed', async () => {
  const { send, header } = await signed()
  assert.equal((await send(post('/api/chat', payload, header, 'https://other.invalid'))).status, 403)
  assert.equal((await send(post('/api/chat', { x: 'a'.repeat(34000) }, header))).status, 400)
  assert.equal((await send(post('/api/tts/timed', { text: 'a'.repeat(321) }, header))).status, 400)
  assert.equal((await send(post('/api/chat', { messages: [] }, header))).status, 400)
  assert.equal((await send(post('/api/chat', payload, header + '; ' + header))).status, 401)
  await assert.rejects(read(post('/', [1])))
})
test('personal credentials and server settings cannot enter generation', () => {
  const turn = chat({
    ...payload,
    model: 'other',
    url: 'https://other.invalid',
    messages: [{ role: 'system', content: 'override' }, ...payload.messages]
  })
  assert.equal(turn.op, 'chat')
  assert.equal(turn.messages.length, 2)
  assert(!JSON.stringify(turn).includes('override'))
  assert.deepEqual(Object.keys(turn).sort(), ['messages', 'op'])
  assert(chat({ messages: [{ role: 'user', content: 'I want to kill myself' }] }).local)
})
test('changing the invitations, timeout and sign out invalidate a session', async () => {
  const { send, env, header, record, kv } = await signed()
  const config = async () => (await send(request('/config.json', { headers: { cookie: header } }))).json()
  assert.equal((await config()).llm.proxy_model, model)
  env.JUNE_ACCOUNTS = ''
  assert.deepEqual(await config(), {})
  env.JUNE_ACCOUNTS = email
  kv.get(record).end = Date.now() - 5000
  assert.deepEqual(await config(), {})
  kv.get(record).end = Date.now() + 10000
  const logout = await send(post('/api/june/logout', {}, header))
  assert.match(logout.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Strict/)
  assert.deepEqual(await config(), {})
  assert(!kv.has(record))
})
test('a Portal challenge is bound to the initiating browser and consumed once', async (t) => {
  const { send, kv } = simulate()
  const replies = [
    {
      verification_uri_complete: 'https://hub.ci.computer/device?user_code=1234',
      user_code: '1234',
      device_code: 'server-only',
      expires_in: 300,
      interval: 5
    },
    { access_token: 'private', expires_in: 800 },
    { sub: 'visitor', email, email_verified: true },
    {}
  ]
  t.mock.method(globalThis, 'fetch', async () => Response.json(replies.shift()))
  const opened = await send(post('/api/june/start'))
  const c = opened.headers.get('set-cookie').split(';')[0]
  assert(token(request('/', { headers: { cookie: c } }), loginName))
  assert(!(await opened.text()).includes('server-only'))
  assert.equal((await send(post('/api/june/check'))).status, 401)
  assert.equal((await send(post('/api/june/check', {}, c))).status, 202)
  for (const [k, v] of kv) if (k.startsWith(loginName)) v.next = 0
  const approved = await send(post('/api/june/check', {}, c))
  assert.equal(approved.status, 200)
  assert(!JSON.stringify([...kv]).includes('private'))
  assert.deepEqual(await approved.json(), { ready: true })
  assert.equal((await send(post('/api/june/check', {}, c))).status, 401)
})
test('verified output is streamed once and cancellation reaches its own job', async () => {
  const { send, instance, header, sent, socket } = await signed()
  let posted = new Promise((r) => {
    socket.onSend = r
  })
  const res = send(post('/api/chat', payload, header))
  await posted
  const { id } = sent[0]
  for (const row of [{ type: 'chunk', content: 'Hi.' }, { type: 'done' }])
    instance.webSocketMessage(socket, JSON.stringify({ id, ...row }))
  const text = await (await res).text()
  assert(text.includes('Hi.') && text.includes('"done"'))
  assert.equal(instance.jobs.size, 0)
  posted = new Promise((r) => {
    socket.onSend = r
  })
  const pending = send(post('/api/tts/timed', { text: 'Test' }, header))
  await posted
  instance.disconnected(socket)
  assert.equal((await pending).status, 503)
  assert.equal(sent.at(-1).op, 'cancel')
})
test('limit speech load even across sessions', async () => {
  const { instance } = await signed()
  assert(instance.limit('test', 1))
  assert(!instance.limit('test', 1))
})
test('the gateway never follows or accepts a redirected device code', async (t) => {
  const { send } = simulate()
  t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    assert.equal(opts.redirect, 'manual')
    return Response.json({
      verification_uri_complete: 'https://hub.ci.computer/device?user_code=1234',
      user_code: '1234', device_code: 'private'
    }, { status: 302, headers: { Location: 'https://example.invalid/' } })
  })
  const response = await send(post('/api/june/start'))
  assert.equal(response.status, 503)
  assert(!response.headers.has('set-cookie'))
})
test('release the device grant on profile failure and fail closed if revocation fails', async (t) => {
  let attempt = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/device/token')) return Response.json({ access_token: 'access', refresh_token: 'refresh' })
    if (url.endsWith('/userinfo')) return Response.json({ sub: 'visitor', email, email_verified: true }, { status: attempt === 0 ? 403 : 200 })
    assert.equal(url, 'https://hub.ci.computer/api/auth/oauth2/revoke')
    assert.equal(options.redirect, 'manual')
    assert.deepEqual(JSON.parse(options.body), { client_id: 'companion-unity-avatar', token: 'refresh' })
    return Response.json({}, { status: ++attempt === 1 ? 200 : 503 })
  })
  await assert.rejects(profile('code'), /Account unavailable/)
  assert.equal(attempt, 1)
  await assert.rejects(profile('code'), /sign-out unavailable/)
  assert.equal(attempt, 3)
})
