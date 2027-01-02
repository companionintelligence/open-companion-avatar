import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { guestTrack, articulation } from './call-rig.mjs'

const speech = { visemes: ['aa', 'PP', 'U', 'sil'], vtimes: [0, 75, 125, 185], vdurations: [75, 50, 60, 15] }
const clip = { pcm: Buffer.alloc(9600, 10).toString('base64'), timings: speech }

test('the guest rig closes on the voiced bilabial and rounds for the vowel, ending at rest', () => {
  const at = articulation(clip)
  assert.ok(at(25).open > 0.35)
  assert.ok(at(100).open < 0.02)
  assert.ok(at(150).round > 0.5)
  assert.equal(at(199).open, 0)
})

test('no Pocket frames replace a guest mid-word, pending renders cannot follow a handoff', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  const sent = []
  const ctrl = new AbortController()
  const late = Promise.withResolvers()
  let opened = false,
    count = 0
  const track = guestTrack(
    async (signal) => {
      signal.addEventListener('abort', () => {
        opened = false
      })
      opened = true
      return { draw: async () => (++count === 3 ? late.promise : 'guest') }
    },
    (...p) => sent.push(p),
    ctrl.signal
  )
  t.mock.timers.tick(50)
  await tick()
  assert.ok(opened)
  assert.equal(sent[0][3], 'mesh')
  track.speak(clip, { id: 'turn', offset: 0 }, ctrl.signal)
  t.mock.timers.tick(40)
  await tick()
  assert.equal(sent.at(-1)[1], 'turn')
  assert.ok(sent.at(-1)[2] >= 0 && sent.at(-1)[2] < 4800)
  assert.equal(track.pocket(), false)
  t.mock.timers.tick(40)
  await tick()
  t.mock.timers.tick(190)
  assert.equal(track.pocket(), true)
  assert.equal(opened, false)
  late.resolve('late')
  await tick()
  assert.equal(sent.length, 2)
})

test('warm returns skip fitting, interruptions discard in-flight rendered speech', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100 })
  const ctrl = new AbortController(),
    turn = new AbortController()
  const first = guestTrack(assert.fail, assert.fail, ctrl.signal)
  assert.equal(first.pocket(), true)
  const pending = Promise.withResolvers()
  const next = guestTrack(async () => ({ draw: () => pending.promise }), assert.fail, ctrl.signal)
  next.speak(clip, { id: 'turn', offset: 0 }, turn.signal)
  t.mock.timers.tick(50)
  await tick()
  turn.abort()
  pending.resolve('stale')
  await tick()
  assert.ok(next.pocket())
  ctrl.abort()
})

test('a page that finishes opening after Pocket takes over never starts painting', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100 })
  const ctrl = new AbortController()
  const pending = Promise.withResolvers()
  let opened
  const track = guestTrack((signal) => {
    opened = signal
    return pending.promise
  }, assert.fail, ctrl.signal)
  t.mock.timers.tick(40)
  assert.ok(track.pocket())
  assert.ok(opened.aborted)
  let draws = 0
  pending.resolve({ draw: () => ++draws })
  await tick()
  assert.equal(draws, 0)
  ctrl.abort()
})
