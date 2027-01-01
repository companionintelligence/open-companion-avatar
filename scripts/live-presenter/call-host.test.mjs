import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import http from 'node:http'
import test from 'node:test'
import WebSocket from 'ws'
import { chromium } from 'playwright'
import { privateRenderer } from './call-renderer.mjs'
import { callHost } from './call-host.mjs'
import { rendererStandby } from './call-standby.mjs'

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
  const availability = await get('/call?features=1')
  assert.equal(availability.headers['cache-control'], 'no-store')
  assert.equal(availability.headers['content-type'], 'application/json')
  assert.deepEqual(JSON.parse(availability.body), { flash: [], photos: false, body: false, voices: false, cast: [] })
  assert.equal((await get('/call?features=1', { host, origin: 'https://other.ts.net' })).code, 403)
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

function standbyFixture(t, init = () => {}, roomForSpare, names) {
  const launched = []
  let idle = true
  const pool = rendererStandby(
    (fail) => async (name, send, signal) => {
      const browser = {
        name,
        send,
        signal,
        fail,
        async startCapture(listener) {
          this.send = listener
        },
      }
      launched.push(browser)
      await init(browser)
      return browser
    },
    () => idle,
    names,
    roomForSpare
  )
  t.after(() => pool.close())
  return {
    pool,
    launched,
    idle: () => {
      idle = true
    },
    busy: () => {
      idle = false
    },
  }
}

test('Mara takes a single unused browser atomically, even while it is loading', async (t) => {
  let release
  const loading = new Promise((resolve) => {
    release = resolve
  })
  const { pool, launched } = standbyFixture(t, () => loading)
  pool.warm()
  pool.warm()
  assert.equal(launched.length, 1)
  assert.equal(launched[0].name, 'mara')
  assert.equal(launched[0].send, undefined)
  const first = new AbortController()
  const second = new AbortController()
  const frames = []
  let crashes = 0
  const a = pool.create(() => crashes++)('mara', (frame) => frames.push(frame), first.signal)
  const b = pool.create(assert.fail)('mara', assert.fail, second.signal)
  assert.equal(launched.length, 2)
  release()
  assert.equal(await a, launched[0])
  assert.equal(await b, launched[1])
  launched[0].send('private')
  assert.deepEqual(frames, ['private'])
  launched[0].fail()
  assert.equal(crashes, 1)
  assert.ok(launched[0].signal.aborted)
  assert.ok(!launched[1].signal.aborted)
  first.abort()
  second.abort()
  pool.warm()
  assert.equal(launched.length, 3)
  pool.close()
  assert.ok(launched[2].signal.aborted)
})

test('a different portrait releases the spare, and no warmup runs during a call', async (t) => {
  const { pool, launched, busy } = standbyFixture(t)
  pool.warm()
  busy()
  const jane = await pool.create(assert.fail)('jane', assert.fail, new AbortController().signal)
  assert.ok(launched[0].signal.aborted)
  assert.equal(jane.name, 'jane')
  pool.warm()
  assert.equal(launched.length, 2)
})

test('a failed standby or a failed resume falls back to a fresh private browser', async (t) => {
  for (const step of ['load', 'resume']) {
    const { pool, launched } = standbyFixture(t, (browser) => {
      if (browser.send) return
      if (step === 'load') throw Error('standby unavailable')
      browser.startCapture = async () => {
        throw Error('lost device')
      }
    })
    pool.warm()
    const fresh = await pool.create(assert.fail)('mara', assert.fail, new AbortController().signal)
    assert.equal(fresh, launched[1])
    assert.ok(launched[0].signal.aborted)
  }
})

test('disconnecting while claiming a standby never spawns a replacement for that caller', async (t) => {
  const { pool, launched } = standbyFixture(t)
  pool.warm()
  const caller = new AbortController()
  const claim = pool.create(assert.fail)('mara', assert.fail, caller.signal)
  caller.abort()
  await assert.rejects(claim, { name: 'AbortError' })
  assert.equal(launched.length, 1)
  assert.ok(launched[0].signal.aborted)
})

test('standby suspends before capture and uses the same local clip for animation and playback', async (t) => {
  const commands = []
  const cdp = Object.assign(new EventEmitter(), {
    send: async (cmd, params) => commands.push(params.state ?? cmd),
  })
  let animated
  const page = Object.assign(new EventEmitter(), {
    goto: async () => {},
    route: async () => {},
    context: () => ({ newCDPSession: async () => cdp }),
    exposeFunction: async (key, fn) => {
      page[key] = fn
    },
    evaluate: async (_fn, data) => {
      if (typeof data === 'boolean') return commands.push(data ? 'show' : 'hide')
      if (!data.id) return
      animated = data.clip
      await page.deliverAudio(data.id, 200)
    },
  })
  const browser = Object.assign(new EventEmitter(), { newPage: async () => page, close: async () => {} })
  t.mock.method(chromium, 'launch', async () => browser)
  const voice = t.mock.fn(async () => ({ pcm: 'AQI=', timings: { visemes: [] } }))
  const controller = new AbortController()
  t.after(() => controller.abort())
  const { signal } = controller
  const renderer = await privateRenderer(assets, assert.fail, voice)('mara', undefined, signal)
  assert.deepEqual(commands, ['hide'])
  assert.equal(cdp.listenerCount('Page.screencastFrame'), 0)
  await renderer.startCapture(assert.fail)
  assert.deepEqual(commands, ['hide', 'show', 'Page.startScreencast'])
  const prepared = await renderer.prepare('Hi.', signal)
  const sent = []
  await renderer.speak('Hi.', (...audio) => sent.push(audio), signal, { id: 'turn', offset: 0 }, prepared)
  assert.deepEqual(
    voice.mock.calls.map((call) => call.arguments),
    [['mara', 'Hi.', signal]]
  )
  assert.equal(animated, prepared)
  assert.deepEqual(sent, [[prepared.pcm, prepared.timings]])
})

test('opening Jane before selecting Mara keeps the standby if the second slot is free', async (t) => {
  const { pool, launched, busy } = standbyFixture(t, undefined, () => 1)
  pool.warm()
  busy()
  const jane = await pool.create(assert.fail)('jane', assert.fail, new AbortController().signal)
  const mara = await pool.create(assert.fail)('mara', assert.fail, new AbortController().signal)
  assert.equal(launched.length, 2)
  assert.equal(jane, launched[1])
  assert.equal(mara, launched[0])
  assert(!mara.signal.aborted)
})

const cast = ['mara', 'jane', 'jack', 'john', 'sasha']

test('all five standbys load one by one, sleep until claimed, and never return to the pool', async (t) => {
  let release
  const wait = new Promise((resolve) => {
    release = resolve
  })
  const { pool, launched, busy, idle } = standbyFixture(
    t,
    () => wait,
    () => 4,
    cast
  )
  pool.warm()
  pool.warm()
  assert.equal(launched.length, 1)
  release()
  for (let i = 1; i < cast.length; i++) {
    await new Promise((resolve) => setImmediate(resolve))
    pool.warm()
    assert.equal(launched.length, i + 1)
  }
  assert.deepEqual(
    launched.map((actor) => actor.name),
    cast
  )
  for (const actor of launched) assert.equal(actor.send, undefined)
  busy()
  const first = new AbortController()
  const jane = await pool.create(assert.fail)('jane', assert.fail, first.signal)
  assert.equal(jane, launched[1])
  first.abort()
  pool.warm()
  assert.equal(launched.length, 5)
  idle()
  pool.warm()
  assert.equal(launched[5].name, 'jane')
  assert.ok(jane.signal.aborted)
  const second = new AbortController()
  assert.equal(await pool.create(assert.fail)('jane', assert.fail, second.signal), launched[5])
  pool.close()
  assert.ok(!launched[5].signal.aborted)
  for (const actor of launched.slice(0, 5)) assert.ok(actor.signal.aborted)
  second.abort()
})

test('standby failure backs off just that actor and warmup pauses while the host is busy', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const { pool, launched, busy, idle } = standbyFixture(
    t,
    (actor) => {
      if (actor.name === 'mara') throw Error('WebGPU unavailable')
    },
    () => 4,
    cast
  )
  pool.warm()
  await new Promise((resolve) => setImmediate(resolve))
  busy()
  t.mock.timers.tick(250)
  assert.equal(launched.length, 1)
  idle()
  pool.schedule()
  for (let i = 1; i < cast.length; i++) {
    t.mock.timers.tick(249)
    assert.equal(launched.length, i)
    t.mock.timers.tick(1)
    await new Promise((resolve) => setImmediate(resolve))
  }
  assert.deepEqual(
    launched.map((actor) => actor.name),
    cast
  )
  assert.ok(launched[0].signal.aborted)
  t.mock.timers.tick(30000 - 250 * cast.length)
  assert.equal(launched.at(-1).name, 'mara')
  assert.equal(launched.length, 6)
  pool.close()
  t.mock.timers.tick(60000)
  assert.equal(launched.length, 6)
})

test('two calls for one actor stay isolated and use spare capacity before adding a sixth browser', async (t) => {
  let free = 5
  const { pool, launched, busy } = standbyFixture(t, undefined, () => free, cast)
  for (let i = 0; i < cast.length; i++) {
    pool.warm()
    await new Promise((resolve) => setImmediate(resolve))
  }
  busy()
  const a = new AbortController()
  const b = new AbortController()
  free = 4
  const first = await pool.create(assert.fail)('jack', assert.fail, a.signal)
  free = 3
  const second = await pool.create(assert.fail)('jack', assert.fail, b.signal)
  assert.notEqual(first, second)
  assert.equal(first.name, 'jack')
  assert.equal(second.name, 'jack')
  assert.equal(launched.filter((actor) => !actor.signal.aborted).length, 5)
  a.abort()
  assert.ok(!second.signal.aborted)
  b.abort()
})
