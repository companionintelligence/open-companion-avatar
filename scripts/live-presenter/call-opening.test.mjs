import assert from 'node:assert/strict'
import test from 'node:test'
import { openingCamera } from './call-opening.mjs'

function fixture() {
  const packets = []
  const camera = openingCamera((...event) => packets.push(event))
  const draft = new AbortController()
  const clip = { pcm: 'AQI=', timings: {} }
  const view = {
    async speak(text, audio, signal, position, actual) {
      assert.equal(actual, clip)
      this.id = position.id
      this.signal = signal
      audio(actual.pcm, actual.timings)
    },
  }
  camera.preview(view, 'Hello', clip, draft.signal)
  return { packets, camera, draft, clip, view }
}

test('keep the opening local until the exact clip and turn are confirmed', async () => {
  const { packets, camera, clip, view } = fixture()
  camera.frame('idle')
  camera.frame('opening', view.id, 78)
  assert.deepEqual(packets, [])
  assert.ok(await camera.confirm(clip, 'turn', (...data) => packets.push(data)))
  assert.deepEqual(packets, [
    ['AQI=', clip.timings],
    ['opening', 'turn', 78],
  ])
  camera.frame('later', view.id, 1111)
  assert.deepEqual(packets.at(-1), ['later', 'turn', 1111])
  camera.frame('second', 'turn', 2450)
  assert.deepEqual(packets.at(-1), ['second', 'turn', 2450])
})

test('no idle or timed leakage after revoking a private preview', async () => {
  const { packets, camera, clip, draft, view } = fixture()
  camera.frame('opening', view.id, 1)
  draft.abort()
  camera.frame('cancelled', view.id, 2304)
  camera.frame('transition')
  assert.equal(await camera.confirm(clip, 'turn', assert.fail), false)
  assert.deepEqual(packets, [])
  assert.ok(view.signal.aborted)
})

test('mismatched and stale openings are dropped and retried through the normal renderer', async () => {
  for (const stale of [true, false]) {
    const { packets, camera, clip, view } = fixture()
    camera.frame('image', view.id, stale ? 9600 : 0)
    assert.equal(await camera.confirm(stale ? clip : { ...clip }, 'turn', assert.fail), false)
    assert.ok(view.signal.aborted)
    camera.frame('late', view.id, 19200)
    assert.deepEqual(packets, [])
  }
})

test('abort during the first motion plan cannot send audio after confirmation', async () => {
  const camera = openingCamera(assert.fail)
  const draft = new AbortController()
  const clip = {}
  let release
  camera.preview(
    {
      speak: () =>
        new Promise((resolve) => {
          release = resolve
        }),
    },
    'Hi',
    clip,
    draft.signal
  )
  const result = camera.confirm(clip, 'turn', assert.fail)
  draft.abort()
  release()
  assert.equal(await result, false)
})
