import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { callProfile, character } from './call-profiles.mjs'
import { flashPool } from './call-flash.mjs'

test('restrict profiles and player choices to host capabilities', () => {
  for (const p of [
    { voice: '../voice' },
    { memory: 'm'.repeat(481) },
    { clone: 'unknown' },
    { photo: 'not a jpeg' },
    { style: '__proto__' },
    { displayName: 'A\nB' },
    { flash: true },
    { body: true },
  ])
    assert.throws(() => callProfile('jane', p, {}))
  const profile = callProfile(
    'jane',
    {
      displayName: 'Sam',
      voice: 'jack',
      style: 'bright',
      memory: 'Likes orchids',
    },
    {}
  )
  assert.match(character('jane', profile), /Sam/)
  assert.doesNotMatch(character('jane', profile), /orchids/)
  assert.doesNotMatch(character('jane', {}), /orchids/)
  assert.throws(() => callProfile('mara', { body: true }, { body: true }))
})

function fake() {
  const requests = []
  return Object.assign(new EventEmitter(), {
    requests,
    speak(id) {
      requests.push(id)
    },
    stop(id) {
      this.stopped = id
    },
    close() {},
  })
}

function capture(lease, sample, id = 'one') {
  const sent = []
  lease.deliver((...packet) => sent.push(packet), 'pocket', id, sample)
  return sent
}

test('FlashHead can render privately but only the matching confirmed opening may release images', (t) => {
  const device = fake()
  const pool = flashPool([device])
  t.after(() => pool.close())
  device.emit('ready', { side: 384 })
  const lease = pool.take()
  const dropped = new AbortController()
  const signal = new AbortController().signal
  const pcm = Buffer.alloc(48000).toString('base64')
  const position = { id: 'one', offset: 0 }
  const first = { pcm }
  const second = { pcm }
  const jpeg = Buffer.from('first frame')
  lease.preview(first, dropped.signal)
  const [stale] = device.requests
  device.emit('frame', { id: stale, index: 0, jpeg })
  assert.deepEqual(capture(lease, 0), [['pocket', 'one', 0]])
  dropped.abort()
  assert.equal(device.stopped, stale)
  lease.preview(second, signal)
  device.emit('frame', { id: stale, index: 0, jpeg: Buffer.from('discarded') })
  device.emit('frame', { id: device.requests[1], index: 0, jpeg })
  assert.deepEqual(capture(lease, 0), [['pocket', 'one', 0]])
  lease.begin(position, pcm, signal, second)
  assert.equal(device.requests.length, 2)
  assert.deepEqual(capture(lease, 0), [[jpeg.toString('base64'), 'one', 0, 'flash']])
  lease.preview(second, signal)
  device.emit('frame', { id: device.requests[2], index: 0, jpeg })
  lease.begin(position, pcm, signal, first)
  assert.equal(device.requests.length, 4)
  assert.deepEqual(capture(lease, 0), [['pocket', 'one', 0]])
})

test('FlashHead sends only two future pictures and uses the exact clock of each phrase', (t) => {
  const device = fake()
  const pool = flashPool([device])
  t.after(() => pool.close())
  device.emit('ready', { side: 384 })
  const lease = pool.take()
  const signal = new AbortController().signal
  const offset = 3371
  lease.begin({ id: 'one', offset: 0 }, Buffer.alloc(offset * 2).toString('base64'), signal)
  lease.begin({ id: 'one', offset }, Buffer.alloc(14400).toString('base64'), signal)
  const first = device.requests[0]
  device.emit('frame', { id: first, index: 3, jpeg: Buffer.from('last') })
  device.emit('frame', { id: first, index: 4, jpeg: Buffer.from('overrun') })
  device.emit('done', { id: first })
  const id = device.requests[1]
  const frames = Array.from({ length: 8 }, (_, i) => Buffer.from('frame ' + i))
  frames.forEach((jpeg, index) => device.emit('frame', { id, index, jpeg }))
  const packet = (i) => [frames[i].toString('base64'), 'one', offset + i * 960, 'flash']
  assert.deepEqual(capture(lease, offset - 1), [
    [Buffer.from('last').toString('base64'), 'one', 2880, 'flash'],
  ])
  assert.deepEqual(capture(lease, offset + 141), [packet(0), packet(1), packet(2)])
  assert.deepEqual(capture(lease, offset + 877), [])
  assert.deepEqual(capture(lease, offset + 1100), [packet(3)])
  assert.deepEqual(capture(lease, offset + 5100), [packet(5), packet(6), packet(7)])
  assert.deepEqual(capture(lease, offset + 6880), [])
})

test('an unavailable future frame never crowds out a later Pocket fallback', (t) => {
  const device = fake()
  const pool = flashPool([device])
  t.after(() => pool.close())
  device.emit('ready', { side: 384 })
  const lease = pool.take()
  lease.begin({ id: 'one', offset: 0 }, Buffer.alloc(48000).toString('base64'), new AbortController().signal)
  const [id] = device.requests
  const jpeg = Buffer.from('a')
  device.emit('frame', { id, index: 0, jpeg })
  device.emit('frame', { id, index: 2, jpeg })
  assert.deepEqual(capture(lease, 0), [[jpeg.toString('base64'), 'one', 0, 'flash']])
  assert.deepEqual(capture(lease, 1035), [
    ['pocket', 'one', 1035],
    [jpeg.toString('base64'), 'one', 1920, 'flash'],
  ])
  device.emit('frame', { id, index: 1, jpeg })
  assert.deepEqual(capture(lease, 1810), [])
  assert.deepEqual(capture(lease, 2600), [])
  assert.deepEqual(capture(lease, 2880), [['pocket', 'one', 2880]])
})

test('only the current turn on the leased GPU may supply a timed portrait', () => {
  const devices = [fake(), fake()]
  const pool = flashPool(devices)
  assert.equal(pool.available(), false)
  devices.forEach((d) => d.emit('ready', { side: 384 }))
  const a = pool.take(),
    b = pool.take()
  assert.equal(pool.take(), undefined)
  const controller = new AbortController()
  const clip = Buffer.alloc(48000).toString('base64')
  a.begin({ id: 'one', offset: 0 }, clip, controller.signal)
  const [id] = devices[0].requests
  const image = Buffer.from('a')
  devices[0].emit('frame', { id, index: 2, jpeg: image })
  assert.deepEqual(capture(a, 0), [['pocket', 'one', 0]])
  assert.deepEqual(capture(a, 1950), [[image.toString('base64'), 'one', 1920, 'flash']])
  devices[0].emit('frame', { id, index: 2, jpeg: image })
  assert.deepEqual(capture(a, 2000), [], 'skip a second browser capture within the same FlashHead frame')
  assert.deepEqual(capture(b, 1950), [['pocket', 'one', 1950]])
  controller.abort()
  assert.equal(devices[0].stopped, id)
  a.close()
  const c = pool.take()
  devices[0].emit('frame', { id, index: 2, jpeg: image })
  assert.deepEqual(capture(c, 1950), [['pocket', 'one', 1950]])
  devices[0].emit('exit')
  assert.deepEqual(capture(c, 1950), [['pocket', 'one', 1950]])
  c.close()
  b.close()
  pool.close()
})
