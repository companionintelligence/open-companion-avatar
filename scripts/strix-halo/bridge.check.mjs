import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { setImmediate as flush, setTimeout as wait } from 'node:timers/promises'
import { rendererBridge } from './bridge.mjs'
import { attach } from './session.mjs'

// Envelope-only image for the transport tests. The browser separately decodes JPEGs.
const jpeg = '/9j/2Q=='
const warm = { event: 'warm', jpeg }
const picture = (id, seq = 0) => ({ event: 'frame', id, seq, pts_ms: seq * 40, jpeg })
const end = (id, frames) => ({ event: 'end', id, frames })
const path = '/local/private worker'

function fixture(t, { samples = 24000, transcript = 'What did we choose?' } = {}) {
  const child = new EventEmitter()
  const commands = []
  const packets = []
  const ws = new EventEmitter()
  ws.readyState = 1
  ws.bufferedAmount = 0
  ws.send = (raw) => packets.push(JSON.parse(raw))
  ws.close = () => {
    ws.readyState = 3
    ws.emit('close')
  }
  child.kill = () => {
    child.signalCode = 'SIGTERM'
    queueMicrotask(() => child.emit('exit'))
  }
  child.stdin = new PassThrough()
  child.stdout = new PassThrough()
  child.stdin.on('data', (data) => commands.push(JSON.parse(data)))
  const renderer = rendererBridge(path, (file, args, opt) => {
    assert.equal(file, path)
    assert.deepEqual(args, [])
    assert.equal(opt.shell, false)
    return child
  })
  assert.ok(renderer)
  t.after(() => renderer.close())
  attach(ws, {
    renderer,
    recognize: () => transcript,
    answer: () => ['Teal walls.', 'Gold reels.'],
    synthesize: () => ({ bytes: Buffer.alloc(2 * samples, 5), timings: { visemes: ['aa'] } })
  })
  const control = (payload) => ws.emit('message', Buffer.from(JSON.stringify(payload)), false)
  const reserve = (op = 'boot', flash = true) => {
    control({ op, name: 'sasha', flash })
    return packets.findLast((p) => p.event === 'ready')
  }
  const ask = async () => {
    ws.emit('message', Buffer.alloc(8000, 2), true)
    await flush()
  }
  const receive = (...rows) => child.stdout.write(rows.map((v) => JSON.stringify(v) + '\n').join(''))
  return { child, packets, commands, renderer, ws, control, reserve, ask, receive }
}

test('no configuration, invalid paths and failed launches do not require a worker', () => {
  const refuse = () => {
    throw Error('Failed to launch')
  }
  assert.equal(rendererBridge('', refuse), undefined)
  assert.equal(rendererBridge('relative', refuse), undefined)
  assert.equal(rendererBridge(path, refuse), undefined)
})

test('worker launch error between reservation and first audio leaves the browser ready for speech', async (t) => {
  const h = fixture(t)
  h.receive(warm)
  const { id } = h.reserve()
  h.child.emit('error', Error('Closed before first audio'))
  await h.ask()
  assert.equal(h.commands.length, 0)
  assert.deepEqual(h.packets.slice(-2), [end(id, 0), { event: 'spoken', id }])
  assert.equal(h.reserve('next').renderer, 'gaussian')
})

test('Gaussian until the next reservation, then send idle, speech and late frames in order', async (t) => {
  const h = fixture(t)
  const initial = h.reserve()
  assert.equal(initial.renderer, 'gaussian')
  h.child.stdout.write('{"eve')
  h.child.stdout.write('nt":"warm","jpeg":"' + jpeg + '"}\n')
  assert.equal(h.renderer.ready, true)
  await h.ask()
  assert.equal(h.commands.length, 0)
  assert.deepEqual(h.packets.at(-2), end(initial.id, 0))
  const { id, renderer } = h.reserve('next')
  assert.equal(renderer, 'both')
  assert.deepEqual(h.packets.at(-1), { ...picture(id), event: 'idle' })
  await h.ask()
  const speech = h.packets.filter((p) => p.id === id && p.event === 'speech')
  assert.equal(speech.length, 2)
  assert.equal(speech[0].rendering, true)
  assert.equal(speech[1].rendering, undefined)
  assert.equal(h.packets.at(-1).event, 'spoken')
  assert.deepEqual(h.commands, [
    { op: 'start', id },
    ...speech.map(({ pcm }) => ({ op: 'audio', id, pcm })),
    { op: 'end', id }
  ])
  h.receive({ ...picture(id), private: 'strip extra fields' }, picture(id, 1), end(id, 2))
  assert.deepEqual(h.packets.slice(-3), [picture(id), picture(id, 1), end(id, 2)])
  assert.equal(h.renderer.ready, true)
})

test('no warm portrait is required, opt-out keeps all replies on the local face', async (t) => {
  const h = fixture(t)
  h.receive({ event: 'warm' })
  assert.equal(h.renderer.ready, true)
  assert.equal(h.reserve('boot', false).renderer, 'gaussian')
  await h.ask()
  assert.equal(h.reserve('next').renderer, 'gaussian')
  assert.equal(h.commands.length, 0)
})

test('interrupt or disconnect cancels GPU work and old frames never enter the next reply', async (t) => {
  const h = fixture(t)
  h.receive(warm)
  const { id } = h.reserve()
  await h.ask()
  h.receive(picture(id))
  h.control({ op: 'interrupt', id, heardSamples: 900 })
  assert.deepEqual(h.commands.at(-1), { op: 'cancel', id })
  assert.deepEqual(h.packets.at(-1), { event: 'interrupted', id })
  const next = h.reserve('next').id
  await h.ask()
  h.receive(picture(id, 1), end(id, 2), picture(next))
  assert.deepEqual(
    h.packets.filter((p) => p.event === 'frame'),
    [picture(id), picture(next)]
  )
  h.ws.close()
  assert.deepEqual(h.commands.at(-1), { op: 'cancel', id: next })
  const n = h.packets.length
  h.receive(picture(next, 1), end(next, 2))
  assert.equal(h.packets.length, n)
  assert.equal(h.renderer.ready, true)
})

test('a missing end packet cannot hold the microphone after the audio finishes', async (t) => {
  const h = fixture(t, { samples: 240 })
  h.receive(warm)
  const { id } = h.reserve()
  await h.ask()
  await wait(125)
  assert.deepEqual(h.commands.at(-1), { op: 'cancel', id })
  assert.deepEqual(h.packets.at(-1), end(id, 0))
  assert.equal(h.reserve('next').renderer, 'both')
})

for (const [name, fault] of [
  ['bad sequence', (h, id) => h.receive(picture(id, 2))],
  ['bad time', (h, id) => h.receive({ ...picture(id, 1), pts_ms: 50 })],
  ['bad JPEG', (h, id) => h.receive({ ...picture(id, 1), jpeg: 'invalid' })],
  ['inconsistent total', (h, id) => h.receive(end(id, 2))],
  [
    'browser backpressure',
    (h, id) => {
      h.ws.bufferedAmount = 1000001
      h.receive(picture(id, 1))
    }
  ],
  ['oversized stdout', (h) => h.child.stdout.write('x'.repeat(524289))],
  ['invalid JSON', (h) => h.child.stdout.write('!\n')],
  ['worker crash', (h) => h.child.emit('exit', 1)],
  ['broken input pipe', (h) => h.child.stdin.emit('error', Error('EPIPE'))]
]) {
  test(name + ' ends only the picture stream, counting exactly the frames forwarded', async (t) => {
    const h = fixture(t)
    h.receive(warm)
    const { id } = h.reserve()
    await h.ask()
    h.receive(picture(id))
    fault(h, id)
    assert.deepEqual(h.packets.at(-1), end(id, 1))
    assert.equal(h.ws.readyState, 1)
    h.ws.bufferedAmount = 0
    h.reserve('next')
    await h.ask()
    assert.equal(h.packets.at(-1).event, 'spoken')
  })
}

test('renderer traffic is bounded when the worker stops consuming PCM', async (t) => {
  const h = fixture(t)
  h.child.stdin.pause()
  h.receive(warm)
  const { id } = h.reserve()
  const busy = h.renderer.start(
    'old',
    () => true,
    () => {}
  )
  assert.ok(busy)
  assert.equal(
    h.renderer.start(
      'another',
      () => true,
      () => {}
    ),
    undefined
  )
  for (let i = 0; i < 8; i++) busy.audio('a'.repeat(510000), 191250)
  assert.ok(h.child.stdin.writableLength <= 2 * 1024 * 1024)
  await h.ask()
  assert.equal(h.ws.readyState, 1)
  assert.ok(h.packets.some((p) => p.event === 'speech' && p.id === id))
})

test('local safety response never goes to the optional renderer', async (t) => {
  const h = fixture(t, { transcript: 'I was stabbed' })
  h.receive(warm)
  const { id } = h.reserve()
  await h.ask()
  assert.equal(h.commands.length, 0)
  assert.deepEqual(h.packets.at(-2), end(id, 0))
})

const bootHot = { op: 'boot', name: 'sasha', flash: true, hotJoin: true }

test('warmup while waiting upgrades one unused, opted-in reservation and publishes its portrait', async (t) => {
  const h = fixture(t)
  h.control(bootHot)
  const { id, renderer } = h.packets.at(-1)
  assert.equal(renderer, 'gaussian')
  h.receive(warm)
  assert.deepEqual(h.packets.slice(2), [
    { event: 'renderer-ready', id, renderer: 'both' },
    { ...picture(id), event: 'idle' }
  ])
  await h.ask()
  assert.deepEqual(h.commands[0], { op: 'start', id })
  assert.equal(h.packets.filter((p) => p.event === 'ready').length, 1)
})

test('warmup after visitor PCM leaves this first reply Gaussian, then upgrades on next', async (t) => {
  const h = fixture(t)
  h.control(bootHot)
  const { id } = h.packets.at(-1)
  const firstAnswer = h.ask()
  h.receive(warm)
  await firstAnswer
  assert.equal(h.commands.length, 0)
  assert.ok(!h.packets.some((p) => p.event === 'renderer-ready' || p.event === 'idle'))
  assert.deepEqual(h.packets.at(-2), end(id, 0))
  assert.equal(h.reserve('next').renderer, 'both')
})

test('warmup follows only the currently open waiting reservation, even without an idle image', async (t) => {
  const h = fixture(t)
  h.control(bootHot)
  await h.ask()
  const { id } = h.reserve('next')
  h.receive({ event: 'warm' })
  assert.deepEqual(h.packets.at(-1), { event: 'renderer-ready', id, renderer: 'both' })
})

test('disconnect before warmup and explicit flash opt-out suppress unsolicited renderer notifications', (t) => {
  for (const flash of [true, false]) {
    const h = fixture(t)
    h.control({ ...bootHot, flash })
    if (flash) h.ws.close()
    h.receive(warm)
    assert.deepEqual(
      h.packets.map((p) => p.event),
      ['intro', 'ready']
    )
  }
})

test('a resident keeps speech available across a failed launch and a crashed renderer', async (t) => {
  const { supervisedRenderer } = await import('./resident.mjs')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let attempts = 0, updates = 0, starts = 0, notify, lost
  const renderer = supervisedRenderer(path, () => {}, (_, __, close) => {
    attempts++
    if (attempts === 1) return
    lost = close
    return {
      ready: false,
      idle: jpeg,
      onWarm(fn) {
        notify = () => {
          this.ready = true
          fn()
        }
      },
      start() { starts++ },
      close
    }
  })
  const unsubscribe = renderer.onWarm(() => assert.fail('stale connection'))
  unsubscribe()
  renderer.onWarm(() => updates++)
  assert.equal(renderer.ready, false)
  t.mock.timers.tick(3000)
  notify()
  assert.equal(updates, 1)
  assert.equal(renderer.ready, true)
  assert.equal(renderer.idle, jpeg)
  renderer.start('first')
  lost()
  renderer.start('offline')
  assert.equal(renderer.ready, false)
  assert.equal(renderer.idle, undefined)
  t.mock.timers.tick(3000)
  notify()
  assert.equal(attempts, 3)
  assert.equal(starts, 1)
  assert.equal(updates, 1)
  renderer.close()
  t.mock.timers.tick(60000)
  assert.equal(attempts, 3)
  assert.equal(renderer.ready, false)
})

test('a resident shutdown clears retries and pending warm callbacks', async (t) => {
  const { supervisedRenderer } = await import('./resident.mjs')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let attempts = 0
  const renderer = supervisedRenderer(path, () => {}, () => { attempts++ })
  renderer.onWarm(() => assert.fail('no remaining caller'))
  renderer.close()
  t.mock.timers.tick(60000)
  assert.equal(attempts, 1)
})

test('a partially padded final block can complete after the nominal audio wall clock', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  // 2.646 seconds at 24 kHz. Frame numbers 64..66 share a 16-frame block.
  const h = fixture(t, { samples: 31746 })
  h.receive(warm)
  const { id } = h.reserve()
  await h.ask()
  t.mock.timers.tick(2250)
  h.receive(...Array.from({ length: 64 }, (_, i) => picture(id, i)))
  t.mock.timers.tick(580)
  assert.equal(h.renderer.ready, false)
  h.receive(picture(id, 64), picture(id, 65), picture(id, 66), end(id, 67))
  assert.deepEqual(h.packets.at(-1), end(id, 67))
  assert.equal(h.renderer.ready, true)
})

test('a stalled last block has only one bounded extension and cannot leak frames', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const h = fixture(t, { samples: 9600 })
  h.receive(warm)
  const { id } = h.reserve()
  await h.ask()
  h.receive(...Array.from({ length: 16 }, (_, i) => picture(id, i)))
  t.mock.timers.tick(900)
  t.mock.timers.tick(799)
  assert.equal(h.renderer.ready, false)
  t.mock.timers.tick(1)
  assert.equal(h.renderer.ready, true)
  assert.deepEqual(h.commands.at(-1), { op: 'cancel', id })
  h.receive(picture(id, 16))
  assert.deepEqual(h.packets.at(-1), end(id, 16))
})

test('a last 16-frame block already in progress gets one complete compute window', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const h = fixture(t, { samples: 15360 })
  h.receive(warm)
  const { id } = h.reserve()
  await h.ask()
  h.receive(...Array.from({ length: 16 }, (_, i) => picture(id, i)))
  t.mock.timers.tick(1340)
  t.mock.timers.tick(660)
  h.receive(...Array.from({ length: 16 }, (_, i) => picture(id, i + 16)), end(id, 32))
  assert.deepEqual(h.packets.at(-1), end(id, 32))
  assert.equal(h.renderer.ready, true)
})

test('a progressing penultimate block can catch up within the same single grace period', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const h = fixture(t, { samples: 23040 })
  h.receive(warm)
  const { id } = h.reserve()
  await h.ask()
  t.mock.timers.tick(1800)
  h.receive(...Array.from({ length: 16 }, (_, i) => picture(id, i)))
  t.mock.timers.tick(220)
  assert.equal(h.renderer.ready, false)
  h.receive(...Array.from({ length: 32 }, (_, i) => picture(id, i + 16)), end(id, 48))
  assert.deepEqual(h.packets.at(-1), end(id, 48))
  assert.equal(h.renderer.ready, true)
})
