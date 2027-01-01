// Opt-in native TinyASR check. Uses bundled recordings, never a live microphone.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { setImmediate as tick } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { loadCallAsr } from './live-presenter/call-asr.mjs'

const questions = {
  '01b04346': 'The last tape just finished. We have a copy of every file.',
  '4e04b031': 'Our new designer starts tomorrow. Where should we begin?',
  '59679ba3': 'Show her the first sketch before we change the colors.',
  '5b163b97': 'Did you hear that click behind us?',
  '6a2b57b0': 'Every single one. Look for the picture with the paper hats.',
  a2ad6f0d: 'Exactly. That was the moment the whole campaign came together.',
  a3d803f3: 'Even the photos from opening night.',
  b9408672: 'The one with the orange sky.',
}

function pcm(id) {
  const path = fileURLToPath(new URL(`../assets/voices/jane/${id}.mp3`, import.meta.url))
  return execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'])
}
const words = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

const recognize = await loadCallAsr()
assert.ok(recognize, 'Configure native call transcription before running this check')
try {
  const listen = (audio) => recognize(audio, AbortSignal.timeout(10000))
  for (const [id, text] of Object.entries(questions)) {
    assert.deepEqual(words(await listen(pcm(id))), words(text), id)
  }

  // Cancel a running job, then immediately reuse the same decoder. Neither
  // the next utterance nor silence should include the cancelled question.
  const next = pcm('5b163b97')
  const job = new AbortController()
  const dropped = assert.rejects(recognize(pcm('a2ad6f0d'), job.signal), { name: 'AbortError' })
  await tick()
  job.abort()
  const [, reply] = await Promise.all([dropped, listen(next)])
  assert.deepEqual(words(reply), words(questions['5b163b97']))
  assert.equal(await listen(Buffer.alloc(32000)), '')
  console.log('Native call ASR passed all eight recordings, cancellation, reuse and silence.')
} finally {
  await recognize.close()
}

// A failed spawn must yield a single handled startup rejection.
await assert.rejects(loadCallAsr({ ...process.env, CALL_TINYASR: process.env.CALL_TINYASR + '/missing' }))
