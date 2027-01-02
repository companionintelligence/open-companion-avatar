import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { guestVoice } from './call-guest.mjs'

test('guest recognition and speech work before fitting, then use the actual camera once', async () => {
  const fit = Promise.withResolvers()
  const controller = new AbortController()
  const { signal } = controller
  const guest = guestVoice(fit.promise, async () => 'native', signal, assert.fail)
  const sent = []
  const audio = (pcm) => sent.push(pcm)
  assert.ok(guest.fitting)
  assert.equal(await guest.transcribe(null, signal), 'native')
  await guest.speak('Hi', audio, signal, { offset: 0 }, { pcm: 'AQI=' })
  assert.deepEqual(sent, ['AQI='])
  fit.resolve({
    speak: (_text, send) => send('camera'),
    transcribe: () => 'live',
  })
  await tick()
  assert.ok(!guest.fitting)
  assert.equal(await guest.transcribe(null, signal), 'live')
  await guest.speak('Next', audio, signal, { offset: 1 }, { pcm: 'AwQ=' })
  assert.deepEqual(sent, ['AQI=', 'camera'])
})

test('aborting a fitting guest retires queued speech and ignores a late fitting failure', async () => {
  const fit = Promise.withResolvers()
  const controller = new AbortController()
  const { signal } = controller
  const guest = guestVoice(fit.promise, assert.fail, signal, assert.fail)
  const speaking = guest.speak(
    'Hi',
    () => {},
    signal,
    { offset: 0 },
    { pcm: Buffer.alloc(48000).toString('base64') }
  )
  controller.abort()
  fit.reject(Error('already gone'))
  await assert.rejects(speaking, { name: 'AbortError' })
  await assert.rejects(guest.speak('late', assert.fail, signal, {}, {}), {
    name: 'AbortError',
  })
})

test('a failed native recognizer can wait for the local backup but cannot replay a cancelled recording', async () => {
  for (const abort of [true, false]) {
    const fit = Promise.withResolvers()
    const turn = new AbortController()
    let count = 0
    const guest = guestVoice(
      fit.promise,
      async () => {
        throw Error('worker closed')
      },
      new AbortController().signal,
      assert.fail
    )
    const request = guest.transcribe(Buffer.from('test'), turn.signal)
    const outcome = abort ? assert.rejects(request, { name: 'AbortError' }) : request
    await tick()
    if (abort) turn.abort()
    fit.resolve({
      transcribe: async (pcm, signal, backup) => {
        assert.equal(signal, turn.signal)
        assert.deepEqual(backup, { backupOnly: true })
        assert.equal(pcm.toString(), 'test')
        count++
        return 'browser'
      },
    })
    if (abort) await outcome
    else assert.equal(await outcome, 'browser')
    assert.equal(count, abort ? 0 : 1)
  }
})

test('a new photo animates every queued phrase once until a clean handoff to Pocket', async () => {
  const fit = Promise.withResolvers()
  const { signal } = new AbortController()
  const heard = [], animated = []
  let active = false
  const guest = guestVoice(fit.promise, assert.fail, signal, assert.fail, undefined, {
    speaking: () => active,
    speak(clip, position, turn) {
      assert.equal(turn, signal)
      active = true
      animated.push([clip.pcm, position.offset])
    },
  })
  const audio = (pcm) => heard.push(pcm)
  await guest.speak('Hi', audio, signal, { offset: 0 }, { pcm: 'AQI=' })
  fit.resolve({ speak: (_text, send) => send('camera') })
  await tick()
  assert.ok(guest.fitting)
  await guest.speak('again', audio, signal, { offset: 1 }, { pcm: 'AwQ=' })
  active = false
  assert.ok(!guest.fitting)
  await guest.speak('Next', audio, signal, { offset: 0 }, { pcm: 'BQY=' })
  assert.deepEqual(heard, ['AQI=', 'AwQ=', 'camera'])
  assert.deepEqual(animated, [['AQI=', 0], ['AwQ=', 1]])
})
