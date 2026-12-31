import assert from 'node:assert/strict'
import { once } from 'node:events'
import http from 'node:http'
import test from 'node:test'
import WebSocket from 'ws'
import { callHost } from './call-host.mjs'

const origin = 'https://host.example.ts.net:15847'
const assets = 'http://127.0.0.1:15857'
const html = '<html><head></head></html>'
const host = new URL(origin).host

test('only a canonical Tailscale HTTPS origin or loopback can run the phone app', () => {
  for (const bad of [
    'https://example.org',
    'https://example.ts.net.attacker.test',
    'http://host.example.ts.net',
    origin + '/call',
    'https://u@host.example.ts.net',
  ])
    assert.throws(() => callHost({ origin: bad, assets, html }))
  for (const remote of [origin, 'http://192.168.1.10', 'http://127.0.0.1/other'])
    assert.throws(() => callHost({ origin: remote, assets: remote, html }))
  assert.throws(() => callHost({ origin, assets, html: 'bad' }))
})

async function fixture(t) {
  const calls = []
  const server = callHost({
    origin,
    assets,
    html,
    model: 'fixed',
    connect: (ws, config) => {
      calls.push(config.model)
      ws.send('connected')
    },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const port = server.address().port
  const get = (path, headers = { host }) =>
    new Promise((resolve, reject) => {
      const request = http.get({ host: '127.0.0.1', port, path, headers }, (res) => {
        let body = ''
        res.on('data', (data) => (body += data))
        res.on('end', () => resolve({ body, headers: res.headers, code: res.statusCode }))
      })
      request.on('error', reject)
    })
  const socket = (headers = { host, origin }, path = '/session') => {
    const ws = new WebSocket('ws://127.0.0.1:' + port + path, { headers })
    t.after(() => ws.terminate())
    return once(ws, 'message').then(([data]) => data.toString())
  }
  return { get, socket, calls }
}

test('only the private entry receives a call marker and microphone access', async (t) => {
  const { get } = await fixture(t)
  const page = await get('/call?presenter=john')
  assert.equal(page.code, 200)
  assert.match(page.body, /avatar-phone-call/)
  assert.equal(page.headers['cache-control'], 'no-store')
  assert.equal(page.headers['permissions-policy'], 'camera=(), microphone=(self)')
  assert.ok(page.headers['content-security-policy'].includes('connect-src wss://' + host + '/session'))
  for (const path of ['/session', '/call/', '/', '/api/chat', '/host-renderer.html'])
    assert.equal((await get(path)).code, 403)
  assert.equal((await get('/call', { host: 'localhost' })).code, 403)
  assert.equal((await get('/call', { host, origin: 'https://other.ts.net' })).code, 403)
})

test('upgrades require exact Host, Origin and path and a free slot', async (t) => {
  const { socket, calls } = await fixture(t)
  for (const headers of [
    { host },
    { host, origin: 'null' },
    { host, origin: 'https://other.ts.net' },
    { host: 'localhost', origin },
  ])
    await assert.rejects(socket(headers))
  await assert.rejects(socket(undefined, '/session?redirect=1'))
  assert.deepEqual(calls, [])
  assert.equal(await socket(), 'connected')
  assert.equal(await socket(), 'connected')
  assert.equal(JSON.parse(await socket()).code, 'busy')
  assert.deepEqual(calls, ['fixed', 'fixed'])
})
