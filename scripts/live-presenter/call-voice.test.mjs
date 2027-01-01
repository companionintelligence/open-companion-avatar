import assert from 'node:assert/strict'
import test from 'node:test'
import { timedVoice } from './call-voice.mjs'
import { PortraitClock } from './call-renderer.mjs'

test('each actor has a distinct host voice and its mouth cues belong to the exact PCM', async () => {
  const pcm = Buffer.alloc(9600, 35).toString('base64')
  const voices = new Set()
  const signal = new AbortController().signal
  const speak = timedVoice({
    async call({ voice, text }, turn) {
      assert.equal(turn, signal)
      assert.equal(text, 'Me.')
      voices.add(voice)
      return {
        pcm,
        rate: 24000,
        ipa: [
          [0.06, 'm', 0.05],
          [0.11, 'i', 0.09],
        ],
      }
    },
  })
  for (const actor of ['jane', 'jack', 'john', 'sasha', 'mara']) {
    const clip = await speak(actor, 'Me.', signal)
    assert.equal(clip.pcm, pcm)
    assert.deepEqual(clip.timings.visemes.slice(0, 2), ['PP', 'I'])
    assert.equal(clip.timings.vtimes[1], 50)
  }
  assert.equal(voices.size, 5)
  await assert.rejects(speak('af_heart', 'Me.', signal), /Unknown presenter/)
})

test('do not forward malformed or interrupted native audio', async () => {
  const turn = new AbortController()
  const bad = timedVoice({ call: async () => ({ rate: 22050 }) })
  await assert.rejects(bad('jane', 'Hey.', turn.signal), /Invalid local speech/)
  let calls = 0
  const late = timedVoice({
    call: async () => {
      calls++
      turn.abort()
    },
  })
  await assert.rejects(late('jane', 'Hey.', turn.signal), { name: 'AbortError' })
  await assert.rejects(late('john', 'Hey.', turn.signal), { name: 'AbortError' })
  assert.equal(calls, 1)
})

test('timestamp captures against the phrase start, retain turn offsets, discard late frames on interrupt', () => {
  const clock = new PortraitClock()
  assert.deepEqual(clock.frame(10), {})
  clock.begin({ id: 'first', offset: 0 }, 1000, 24000)
  assert.equal(clock.frame(998), undefined)
  assert.deepEqual(clock.frame(1010), { id: 'first', sample: 240 })
  assert.equal(clock.frame(1020), undefined)
  assert.deepEqual(clock.frame(1995), { id: 'first', sample: 23880 })
  clock.begin({ id: 'first', offset: 24000 }, 2001, 24000)
  assert.equal(clock.frame(2000), undefined)
  assert.deepEqual(clock.frame(2006), { id: 'first', sample: 24120 })
  clock.interrupt(2010)
  assert.equal(clock.frame(2009), undefined)
  assert.deepEqual(clock.frame(2011), {})
  clock.begin({ id: 'next', offset: 0 }, 2500, 12000)
  assert.equal(clock.frame(NaN), undefined)
  assert.deepEqual(clock.frame(2501), { id: 'next', sample: 24 })
  assert.deepEqual(clock.frame(3000), {})
})

test('barge-in releases the renderer while the shared Python queue drains the old clip', async () => {
  const turn = new AbortController()
  let finish
  const speak = timedVoice({
    call: () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  })
  const first = speak('jane', 'Stop me.', turn.signal)
  turn.abort()
  const timeout = new Promise((_, reject) => {
    setTimeout(() => reject(Error('Blocked on the worker')), 100)
  })
  try {
    await assert.rejects(Promise.race([first, timeout]), { name: 'AbortError' })
  } finally {
    finish({})
  }
})

test('audio for a future phrase can arrive while the last mouth poses are still on screen', () => {
  const clock = new PortraitClock()
  clock.begin({ id: 'turn', offset: 0 }, 1000, 24000)
  assert.deepEqual(clock.frame(1100), { id: 'turn', sample: 2400 })
  clock.begin({ id: 'turn', offset: 24000 }, 2000, 24000)
  assert.deepEqual(clock.frame(1880), { id: 'turn', sample: 21120 })
  assert.deepEqual(clock.frame(2001), { id: 'turn', sample: 24024 })
  assert.equal(clock.frame(1998), undefined)
  clock.begin({ id: 'turn', offset: 48000 }, 3000, 24000)
  clock.interrupt(2890)
  assert.deepEqual(clock.frame(3020), {})
})
