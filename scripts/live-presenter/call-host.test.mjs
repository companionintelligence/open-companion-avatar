import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import http from 'node:http'
import test from 'node:test'
import WebSocket from 'ws'
import { chromium } from 'playwright'
import { motionRequest, privateRenderer } from './call-renderer.mjs'
import { callHost } from './call-host.mjs'
import { rendererStandby } from './call-standby.mjs'

const origin = 'https://host.example.ts.net:15847'
const assets = 'http://127.0.0.1:15857'
const html = '<html><head></head></html>'
const host = new URL(origin).host

test('compact speech expands to the exact native input, bounded by the original 110-frame window', () => {
  const full = Buffer.alloc(70800 * 4)
  const pose = {
    cond: Buffer.alloc(6320 * 4).toString('base64'),
    kp: Buffer.alloc(265 * 4).toString('base64'),
  }
  const reconstruct = (soundAt, sound) => motionRequest({ ...pose, soundAt, sound })
  const silence = full.toString('base64')
  assert.deepEqual(reconstruct(70800, ''), { ...pose, sound: silence })
  for (const start of [0, 23457, 70797]) {
    full.fill(0)
    full.writeFloatLE(-0, start * 4)
    full.writeFloatLE(-0.123, start * 4 + 4)
    full.writeFloatLE(1e-41, start * 4 + 8)
    const middle = full.subarray(start * 4, start * 4 + 12).toString('base64')
    assert.deepEqual(reconstruct(start, middle), { ...pose, sound: full.toString('base64') })
  }
  assert.deepEqual(reconstruct(0, silence), { ...pose, sound: silence })
  assert.deepEqual(motionRequest({ ...pose, sound: silence }), { ...pose, sound: silence })
  for (const at of [null, -1, 0.5, 2, '3', 70803, Infinity, NaN, Number.MAX_SAFE_INTEGER])
    assert.throws(() => reconstruct(at, ''))
  for (const invalid of [null, {}, 'A', 'A'.repeat(377616)]) assert.throws(() => reconstruct(0, invalid))
  assert.throws(() => reconstruct(3, silence))
  assert.throws(() => motionRequest({ ...pose, sound: '' }))
})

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
  assert.deepEqual(JSON.parse(availability.body), {
    flash: [],
    photos: false,
    body: false,
    voices: false,
    cast: [],
  })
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

function standbyFixture(t, init = () => {}, names, options) {
  const launched = []
  let listening = true
  const pool = rendererStandby(
    (fail) =>
      async (name, send, signal, profile = {}) => {
        const browser = {
          name,
          profile,
          send,
          signal,
          fail,
          async startCapture(listener, preferences) {
            this.send = listener
            this.preferences = preferences
          },
        }
        launched.push(browser)
        await init(browser)
        return browser
      },
    () => listening,
    names,
    options
  )
  t.after(() => pool.close())
  return {
    pool,
    launched,
    resume: () => {
      listening = true
    },
    paused: () => {
      listening = false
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

test('a cold portrait never evicts an unused standby', async (t) => {
  const { pool, launched, paused } = standbyFixture(t)
  pool.warm()
  paused()
  const jane = await pool.create(assert.fail)('jane', assert.fail, new AbortController().signal)
  assert.ok(!launched[0].signal.aborted)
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

function fakeRenderer(t) {
  const commands = []
  const cdp = Object.assign(new EventEmitter(), {
    send: async (cmd) => commands.push(cmd),
  })
  let animated
  let opened
  const page = Object.assign(new EventEmitter(), {
    goto: async () => {},
    emulateMedia: async (data) => commands.push(data),
    route: async () => {},
    context: () => ({ newCDPSession: async () => cdp }),
    exposeFunction: async (key, fn) => {
      page[key] = fn
    },
    evaluate: async (_fn, data) => {
      if (typeof data === 'boolean') return commands.push(data ? 'show' : 'hide')
      if (typeof data === 'string') return commands.push({ photo: data })
      if (!data.actor && data.photo) return commands.push(data)
      if (data.actor) opened = data
      if (!data.id) return
      animated = data.clip
      await page.deliverAudio(data.id, 200)
    },
  })
  const browser = Object.assign(new EventEmitter(), { newPage: async () => page, close: async () => {} })
  const launch = t.mock.method(chromium, 'launch', async () => browser)
  const voice = t.mock.fn(async () => ({ pcm: 'AQI=', timings: { visemes: [] } }))
  const controller = new AbortController()
  t.after(() => controller.abort())
  const { signal } = controller
  return {
    commands,
    launch,
    cdp,
    page,
    voice,
    signal,
    create: privateRenderer(assets, assert.fail, voice),
    animated: () => animated,
    opened: () => opened,
  }
}

test('only Pocket browsers receive the host GPU choice, and only a guest standby warms photo fitting', async (t) => {
  const prev = process.env.CALL_MARA_DRI_PRIME
  const device = 'pci-0000_83_00_0!'
  process.env.CALL_MARA_DRI_PRIME = device
  t.after(() => {
    if (prev === undefined) delete process.env.CALL_MARA_DRI_PRIME
    else process.env.CALL_MARA_DRI_PRIME = prev
  })
  const { signal, create, launch, opened } = fakeRenderer(t)
  await create('mara', undefined, signal, { guestStandby: true })
  assert.equal(opened().guestStandby, true)
  assert.equal(opened().photo, undefined)
  await create('jane', undefined, signal)
  assert.equal(opened().guestStandby, undefined)
  assert.equal(launch.mock.calls[1].arguments[0].env, undefined)
  await create('mara', assert.fail, signal, { photo: '/9j/2Q==' })
  assert.equal(opened().guestStandby, undefined)
  if (process.platform === 'linux') {
    for (const i of [0, 2]) assert.equal(launch.mock.calls[i].arguments[0].env.DRI_PRIME, device)
  }
})

test('standby suspends before capture and uses the same local clip for animation and playback', async (t) => {
  const { commands, cdp, voice, signal, create, animated } = fakeRenderer(t)
  const renderer = await create('mara', undefined, signal)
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
  assert.equal(animated(), prepared)
  assert.deepEqual(sent, [[prepared.pcm, prepared.timings]])
})

test('warm guest applies reduced motion and the private photo before a single frame is captured', async (t) => {
  const { commands, signal, create } = fakeRenderer(t)
  const renderer = await create('mara', undefined, signal)
  await renderer.startCapture(assert.fail, { photo: '/9j/2Q==', reducedMotion: true })
  assert.deepEqual(commands, [
    'hide',
    { reducedMotion: 'reduce' },
    { photo: '/9j/2Q==' },
    'show',
    'Page.startScreencast',
  ])
})

test('warm body uses reduced motion without a photo change', async (t) => {
  const { commands, signal, create } = fakeRenderer(t)
  const renderer = await create('jane', undefined, signal, { body: true })
  await renderer.startCapture(assert.fail, { reducedMotion: true })
  assert.deepEqual(commands, ['hide', { reducedMotion: 'reduce' }, 'show', 'Page.startScreencast'])
})

test('fresh guest loads its photo at open and never changes it again', async (t) => {
  const { commands, signal, create, opened } = fakeRenderer(t)
  await create('mara', assert.fail, signal, { photo: '/9j/2Q==', reducedMotion: true })
  assert.equal(opened().photo, '/9j/2Q==')
  assert.deepEqual(commands, ['Page.startScreencast'])
})

for (const cold of [true, false]) {
  test(
    'quiet ' + (cold ? 'fresh' : 'standby') + ' renderer resumes with one sender and a fresh clock',
    async (t) => {
      const { commands, signal, create, cdp } = fakeRenderer(t)
      const before = t.mock.fn()
      const after = t.mock.fn()
      const renderer = await create('mara', cold ? before : undefined, signal)
      if (!cold) await renderer.startCapture(before)
      const event = 'Page.screencastFrame'
      const stale = cdp.listeners(event)[0]
      const packet = { sessionId: 7, data: 'one', metadata: { timestamp: Date.now() / 1000 } }
      cdp.emit(event, packet)
      assert.equal(before.mock.calls.length, 1)
      await renderer.pauseCapture()
      assert.equal(cdp.listenerCount(event), 0)
      assert.deepEqual(commands.slice(-2), ['Page.stopScreencast', 'hide'])
      await assert.rejects(renderer.startCapture(after, { photo: 'different' }))
      await renderer.startCapture(after)
      assert.deepEqual(commands.slice(-2), ['show', 'Page.startScreencast'])
      assert.equal(cdp.listenerCount(event), 1)
      stale({ ...packet, data: 'old' })
      cdp.emit(event, { ...packet, data: 'new' })
      assert.equal(before.mock.calls.length, 1)
      assert.deepEqual(
        after.mock.calls.map((call) => call.arguments[0]),
        ['new']
      )
      renderer.close()
      assert.equal(cdp.listenerCount(event), 0)
      await assert.rejects(renderer.startCapture(after))
    }
  )
}

test('private media activity permanently disqualifies a renderer from quiet switching', async (t) => {
  const { signal, create } = fakeRenderer(t)
  for (const action of ['prepare', 'transcribe', 'speak']) {
    const view = await create('mara', assert.fail, signal)
    if (action === 'prepare') await view.prepare('Hi.', signal)
    if (action === 'transcribe') await view.transcribe(Buffer.alloc(2), signal)
    if (action === 'speak') await view.speak('Hi.', () => {}, signal, { id: 'turn', offset: 0 })
    await assert.rejects(view.pauseCapture())
    view.close()
  }
})

test('a fitted guest stays on the local pipe, and a callback cannot survive a pause', async (t) => {
  const { commands, signal, create, opened, page } = fakeRenderer(t)
  const learnt = t.mock.fn()
  const photo = '/9j/2Q=='
  const first = await create('mara', assert.fail, signal, { photo, fit: { learnt } })
  assert.deepEqual(opened().fit, { learn: true })
  await page.deliverFit('YQ==')
  assert.equal(learnt.mock.calls.length, 1)
  await first.pauseCapture()
  await page.deliverFit('Yg==')
  assert.equal(learnt.mock.calls.length, 1)
  first.close()
  const next = await create('mara', undefined, signal)
  await next.startCapture(assert.fail, { photo, fit: { made: 'YQ==', learnt } })
  assert.deepEqual(commands.at(-3), { photo, fit: { made: 'YQ==' } })
  next.close()
})

test('opening Jane before selecting Mara keeps the Mara standby', async (t) => {
  const { pool, launched, paused } = standbyFixture(t)
  pool.warm()
  paused()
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
  const { pool, launched, paused, resume } = standbyFixture(t, () => wait, cast)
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
  await new Promise((resolve) => setImmediate(resolve))
  for (const actor of launched) assert.equal(actor.send, undefined)
  paused()
  const first = new AbortController()
  const jane = await pool.create(assert.fail)('jane', assert.fail, first.signal)
  assert.equal(jane, launched[1])
  first.abort()
  pool.warm()
  assert.equal(launched.length, 5)
  resume()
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

test('standby failure backs off just that actor and respects the host lifecycle', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const { pool, launched, paused, resume } = standbyFixture(
    t,
    (actor) => {
      if (actor.name === 'mara') throw Error('WebGPU unavailable')
    },
    cast
  )
  pool.warm()
  await new Promise((resolve) => setImmediate(resolve))
  paused()
  t.mock.timers.tick(250)
  assert.equal(launched.length, 1)
  resume()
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

async function fill(pool, count) {
  for (let i = 0; i < count; i++) {
    pool.warm()
    await new Promise((resolve) => setImmediate(resolve))
  }
}

test('two calls for one actor stay isolated without sacrificing any other preset', async (t) => {
  const { pool, launched } = standbyFixture(t, undefined, cast)
  await fill(pool, cast.length)
  const a = new AbortController()
  const b = new AbortController()
  const first = await pool.create(assert.fail)('jack', assert.fail, a.signal)
  const second = await pool.create(assert.fail)('jack', assert.fail, b.signal)
  assert.notEqual(first, second)
  assert.equal(first.name, 'jack')
  assert.equal(second.name, 'jack')
  assert.equal(launched.filter((actor) => !actor.signal.aborted).length, 6)
  a.abort()
  assert.ok(!second.signal.aborted)
  b.abort()
})

test('two complete laps of the picker use ten distinct sleeping browsers, even during a refill', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const { pool, launched } = standbyFixture(t, undefined, cast, { depth: 2 })
  await fill(pool, 11)
  assert.deepEqual(
    launched.map((slot) => slot.name),
    [...cast, ...cast]
  )
  for (const [i, name] of [...cast, ...cast].entries()) {
    const client = new AbortController()
    assert.equal(await pool.create(assert.fail)(name, assert.fail, client.signal), launched[i])
    if (i === 0) {
      t.mock.timers.tick(250)
      assert.equal(launched.length, 11)
      assert.equal(launched[10].name, 'mara')
      assert.equal(launched[10].send, undefined)
      assert.ok(!launched[0].signal.aborted)
    }
    client.abort()
  }
  assert.equal(launched.length, 11)
  for (const browser of launched.slice(0, 10)) assert.ok(browser.signal.aborted)
  assert.ok(!launched[10].signal.aborted)
})

test('body and photo checkouts have dedicated spares and never put caller data into a standby', async (t) => {
  const { pool, launched } = standbyFixture(t, undefined, cast, { body: true, photos: true })
  await fill(pool, 11)
  assert.equal(launched.length, 10)
  assert.ok(launched.every((slot) => !slot.profile.photo && !slot.send))
  const client = new AbortController()
  const reserve = pool.create(assert.fail)
  for (const name of cast.slice(1)) {
    const body = await reserve(name, assert.fail, client.signal, { body: true, reducedMotion: true })
    assert.ok(body.profile.body)
    assert.equal(body.preferences.reducedMotion, true)
    assert.equal(body.name, name)
  }
  const custom = await reserve('mara', assert.fail, client.signal, { photo: 'first', memory: 'private' })
  assert.equal(custom.preferences.photo, 'first')
  assert.equal(custom.profile.guestStandby, true)
  assert.equal(custom.preferences.memory, undefined)
  assert.equal(launched.length, 10)
  client.abort()
  assert.ok(launched.slice(5).every((slot) => slot.signal.aborted))
  const next = new AbortController()
  const another = await reserve('mara', assert.fail, next.signal, { photo: 'second' })
  assert.equal(another.profile.photo, 'second')
  assert.notEqual(another, custom)
  assert.equal(launched.length, 11)
  for (const [i, name] of cast.entries())
    assert.equal(await reserve(name, assert.fail, next.signal), launched[i])
  next.abort()
})

test('a missing last copy is replenished before a duplicate and a failed resume uses the next fresh copy', async (t) => {
  const { pool, launched } = standbyFixture(t, undefined, cast, { depth: 2 })
  await fill(pool, 10)
  const caller = new AbortController()
  const reserve = pool.create(assert.fail)
  await reserve('mara', assert.fail, caller.signal)
  launched[4].startCapture = async () => {
    throw Error('lost device')
  }
  assert.equal(await reserve('sasha', assert.fail, caller.signal), launched[9])
  assert.ok(launched[4].signal.aborted)
  await fill(pool, 1)
  assert.equal(launched[10].name, 'sasha')
  caller.abort()
})

test('a switch during startup cannot starve unseen presets or block the loader with a hung browser', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const { pool, launched } = standbyFixture(
    t,
    (slot) => {
      if (slot.name === 'jane') return new Promise(() => {})
    },
    cast
  )
  await fill(pool, 1)
  const first = new AbortController()
  const actor = await pool.create(assert.fail)('mara', assert.fail, first.signal)
  t.mock.timers.tick(250)
  assert.equal(launched[1].name, 'jane')
  t.mock.timers.tick(25000)
  await new Promise((resolve) => setImmediate(resolve))
  t.mock.timers.tick(250)
  assert.ok(launched[1].signal.aborted)
  assert.equal(launched[2].name, 'jack')
  assert.ok(!actor.signal.aborted)
  first.abort()
})

test('a cloned guest can speak during fitting but never starts speculative synthesis', async (t) => {
  const { signal, page } = fakeRenderer(t)
  const wait = Promise.withResolvers()
  const opened = Promise.withResolvers()
  const fromBrowser = page.evaluate
  page.evaluate = (fn, request) => {
    if (request?.actor) {
      opened.resolve()
      return wait.promise
    }
    return fromBrowser(fn, request)
  }
  const pcm = Buffer.alloc(480, 7).toString('base64')
  const speak = t.mock.fn(async () => ({ pcm }))
  const connected = Promise.withResolvers()
  const server = callHost({
    origin, assets, html, photos: true,
    recognize: async () => 'Hello',
    clones: { names: ['test'], speak, close() {} },
    connect: (_, config) => connected.resolve(config),
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const ws = new WebSocket('ws://127.0.0.1:' + server.address().port + '/session', {
    headers: { host, origin },
  })
  t.after(() => {
    wait.resolve()
    ws.terminate()
    server.close()
  })
  await once(ws, 'open')
  const { createRenderer } = await connected.promise
  const result = createRenderer('mara', assert.fail, signal, { clone: 'test', photo: 'AQI=' }, 'visit')
  await opened.promise
  const camera = await Promise.race([result, new Promise((resolve) => setImmediate(resolve))])
  assert.ok(camera, 'The call should be reserved before the fit completes')
  assert.equal(camera.prepare, undefined)
  assert.equal(speak.mock.calls.length, 0)
  const sent = []
  await camera.speak('Hi', (audio) => sent.push(audio), signal, { id: 'turn', offset: 0 })
  assert.deepEqual(sent, [pcm])
  assert.equal(speak.mock.calls.length, 1)
  wait.resolve()
})
