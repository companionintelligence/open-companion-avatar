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
    { displayName: 'Sam', voice: 'jack', style: 'bright', memory: 'Likes orchids' },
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
  assert.equal(a.picture('one', 0), undefined)
  assert.equal(a.picture('one', 1950), image)
  devices[0].emit('frame', { id, index: 2, jpeg: image })
  assert.equal(a.picture('one', 2000), null, 'skip a second browser capture within the same FlashHead frame')
  assert.equal(b.picture('one', 1950), undefined)
  controller.abort()
  assert.equal(devices[0].stopped, id)
  a.close()
  const c = pool.take()
  devices[0].emit('frame', { id, index: 2, jpeg: image })
  assert.equal(c.picture('one', 1950), undefined)
  devices[0].emit('exit')
  assert.equal(c.picture('one', 1950), undefined)
  c.close()
  b.close()
  pool.close()
})
