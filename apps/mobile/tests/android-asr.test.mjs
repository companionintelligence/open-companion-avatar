import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { compareSearch } from '../scripts/check-android-asr.mjs'

const items = ['stop', 'come to my left', ''].map((expected, id) => ({
  id,
  expected,
  length: 640,
  sha256: String(id).repeat(64),
  group: expected ? 'motion' : 'nonSpeech'
}))
const samples = items.flatMap(({ id, length, sha256 }) =>
  ['existing', 'fast'].map((profile) => ({
    id,
    profile,
    sha256,
    bytes: length,
    cpuMs: 20,
    result: {
      text: (profile === 'existing' ? ['stop', 'come left', ''] : ['stop now', 'COME   to my left', 'stop'])[
        id
      ]
    }
  }))
)

test('word-weighted error excludes silence and reports paired losses alongside gains', () => {
  assert.deepEqual(compareSearch(items, samples.toReversed()), {
    speech: 2,
    controls: 1,
    referenceWords: 5,
    existing: {
      exact: 1,
      errors: 2,
      falseTranscripts: 0,
      cpuMs: 60,
      werPct: 40
    },
    fast: { exact: 1, errors: 1, falseTranscripts: 1, cpuMs: 60, werPct: 20 },
    exactGained: 1,
    exactLost: 1,
    newFalseTranscripts: 1
  })
})

test('substitutions and completely missed speech count as errors', () => {
  const changed = structuredClone(samples)
  changed[1].result.text = 'go'
  changed[3].result.text = ''
  assert.equal(compareSearch(items, changed).fast.errors, 5)
})

test('refuses missing pairs, reused inputs, ambiguous silence and invalid timings', () => {
  for (const change of [
    (a, b) => b.pop(),
    (a, b) => {
      b[1] = b[0]
    },
    (a) => {
      a[1].sha256 = a[0].sha256
    },
    (a) => {
      a[2].group = 'motion'
    },
    (a, b) => {
      b[3].sha256 = a[0].sha256
    },
    (a, b) => {
      b[2].bytes--
    },
    (a, b) => {
      b[5].cpuMs = NaN
    },
    (a, b) => {
      b[5].profile = '__proto__'
    },
    (a, b) => {
      delete b[0].result.text
    }
  ]) {
    const a = structuredClone(items),
      b = structuredClone(samples)
    change(a, b)
    assert.throws(() => compareSearch(a, b), /evidence/)
  }
})

test('failed CLI validation conceals the supplied path', () => {
  const script = fileURLToPath(new URL('../scripts/check-android-asr.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [script, 'private-visitor-path'], {
    encoding: 'utf8'
  })
  assert.equal(result.status, 2)
  assert.doesNotMatch(result.stderr + result.stdout, /private-visitor-path/)
})
