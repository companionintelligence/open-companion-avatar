// Explicit hardware smoke test. No output files or reference names.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { loadClones } from '../call-clones.mjs'

const started = performance.now()
const clones = await loadClones()
assert.ok(clones, 'Set CALL_CLONES to an approved private test configuration')
try {
  const readyMs = Math.round(performance.now() - started)
  const name = clones.names[0]
  const interrupted = new AbortController()
  const first = clones.speak(name, 'Please skip this line.', interrupted.signal)
  const cancelled = assert.rejects(first, { name: 'AbortError' })
  await delay(50)
  interrupted.abort()
  await cancelled
  for (const text of ['I am a local test voice.', 'Today is a great day to go for a walk.']) {
    const before = performance.now()
    const { pcm } = await clones.speak(name, text, AbortSignal.timeout(40000))
    const durationMs = Math.round(performance.now() - before)
    const bytes = Buffer.from(pcm, 'base64')
    assert.ok(bytes.length > 24000 && bytes.length <= 1440000)
    let energy = 0
    for (let i = 0; i < bytes.length; i += 2) energy += bytes.readInt16LE(i) ** 2
    assert.ok(Math.sqrt((2 * energy) / bytes.length) > 32, 'Expected audible speech')
    console.log({ readyMs, durationMs, speechMs: Math.round(bytes.length / 48) })
  }
} finally {
  clones.close()
}
