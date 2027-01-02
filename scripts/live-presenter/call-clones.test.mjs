import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolve } from 'node:path'
import { cloneConfig, cloneVoices, loadClones } from './call-clones.mjs'

const signal = new AbortController().signal
const voice = { name: 'Local Test', consent: true, wav: resolve('reference.wav') }
const fixture = (...voices) => ({ python: resolve('python'), models: resolve('models'), voices })

test('no implicit clones, paths from the phone or unconsented references', async () => {
  assert.equal(await loadClones({}), undefined)
  await assert.rejects(loadClones({ CALL_CLONES: 'voices.json' }), /absolute/)
  for (const overrides of [
    { consent: false },
    { consent: 'yes' },
    { consent: undefined },
    { wav: 'http://example.test/voice.wav' },
    { wav: 'relative.wav' },
    { name: '../voice' },
  ])
    assert.throws(() => cloneConfig(fixture({ ...voice, ...overrides })))
  assert.throws(() => cloneConfig(fixture(voice, { ...voice, name: 'local test' })))
  assert.deepEqual(cloneConfig(fixture(voice)).names, ['Local Test'])
})

test('only a listed voice index and bounded text reach the worker', async () => {
  const inputs = []
  const pcm = Buffer.alloc(9600, 17).toString('base64')
  const { speak } = cloneVoices(['Local Test'], {
    async call(input) {
      inputs.push(input)
      return { pcm }
    },
  })
  for (const name of ['/tmp/private.wav', 'toString', 'Missing'])
    await assert.rejects(speak(name, 'Hi', signal))
  for (const text of ['', 'A'.repeat(321), null]) await assert.rejects(speak('Local Test', text, signal))
  assert.deepEqual(await speak('Local Test', 'Hi', signal), { pcm })
  assert.deepEqual(inputs, [{ voice: 0, text: 'Hi' }])
})

test('interruptions release the caller and suppress late results', async () => {
  const controller = new AbortController()
  let complete
  const worker = {
    call() {
      return new Promise((resolve) => {
        complete = resolve
      })
    },
  }
  const { speak } = cloneVoices(['Voice'], worker)
  const pending = speak('Voice', 'Hello', controller.signal)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  complete({ pcm: 'AAA=' })
  await assert.rejects(speak('Voice', 'Hello', controller.signal), { name: 'AbortError' })
})

test('reject malformed or oversized PCM', async () => {
  for (const pcm of ['', '!', 'Aw==', 'A'.repeat(1920004)]) {
    const { speak } = cloneVoices(['Voice'], {
      async call() {
        return { pcm }
      },
    })
    await assert.rejects(speak('Voice', 'Hello', signal))
  }
})
