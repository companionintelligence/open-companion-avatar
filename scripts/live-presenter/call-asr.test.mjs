import assert from 'node:assert/strict'
import test from 'node:test'
import { loadCallAsr, transcript } from './call-asr.mjs'
import { recognizeClip } from './call-renderer.mjs'

const pcm = Buffer.alloc(8000, 3)
const signal = new AbortController().signal

test('host recognition stays optional and cannot launch an executable from PATH', async () => {
  assert.equal(await loadCallAsr({}), undefined)
  await assert.rejects(loadCallAsr({ CALL_TINYASR: 'tinyasr' }), /absolute/)
})

test('use one native result, including silence, and keep the browser as local fallback', async () => {
  let calls = 0
  const browser = async () => {
    calls++
    return 'browser'
  }
  const native = async (bytes, turn) => {
    assert.equal(bytes, pcm)
    assert.equal(turn, signal)
    return ''
  }
  assert.equal(await recognizeClip(pcm, signal, native, browser), '')
  assert.equal(calls, 0)
  assert.equal(await recognizeClip(pcm, signal, undefined, browser), 'browser')
  const unavailable = async () => {
    throw Error('worker stopped')
  }
  assert.equal(await recognizeClip(pcm, signal, unavailable, browser), 'browser')
  assert.equal(calls, 2)
})

test('cancellation suppresses a late transcript or a second recognition attempt', async () => {
  for (const fail of [true, false]) {
    const turn = new AbortController()
    const native = async () => {
      turn.abort()
      if (fail) throw Error()
      return 'late'
    }
    let fallback = false
    await assert.rejects(
      recognizeClip(pcm, turn.signal, native, () => (fallback = true)),
      { name: 'AbortError' }
    )
    assert.equal(fallback, false)
  }
})

test('recognition lines preserve silence and Pocket pause punctuation and reject bad framing', () => {
  assert.equal(transcript('words '), '')
  assert.equal(transcript('words What ... How are you …'), 'What. How are you…')
  for (const row of ['ready', 'words', 'words a\nb', 'words ' + 'a'.repeat(4097)])
    assert.throws(() => transcript(row))
})
