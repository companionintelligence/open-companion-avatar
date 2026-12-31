import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'vitest'
import { fileURLToPath } from 'node:url'
import { limit, readShelf } from '../../apps/web/src/studio/format.ts'

// Each integration case runs several independent Node processes against a shared catalog.
const cliTimeout = { timeout: 30_000 }
const command = fileURLToPath(new URL('./publish.mjs', import.meta.url))
const guide = {
  format: 'companion.guide',
  version: 1,
  name: 'Renée',
  role: 'Teacher',
  direction: 'Ask for a word.',
  example: 'Which word is new?',
  body: 'neural-jane',
  outfit: 0,
  voice: 'june',
  manner: 'friendly',
  light: 'studio'
}

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'studio-publish-'))
  t.onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
  const shelf = join(directory, 'catalog.json')
  const file = join(directory, 'pack.json')
  writeFileSync(shelf, '[]')
  writeFileSync(file, JSON.stringify(guide))
  const run = (...args) =>
    spawnSync(process.execPath, [command, '--catalog', shelf, ...args], { encoding: 'utf8' })
  const approve = () => run('--approve', file)
  const raw = () => readFileSync(shelf, 'utf8')
  return { run, approve, raw, file, directory, shelf }
}

test(
  'publish, read with the app validator, refuse collisions, remove and preserve web readability',
  cliTimeout,
  (t) => {
    const { approve, run, raw, directory, file, shelf } = fixture(t)
    const publication = approve()
    assert.equal(publication.status, 0, publication.stderr)
    assert.deepEqual(readShelf(JSON.parse(raw())), [guide])
    // Windows keeps no such modes: Node reports 0o666 there for every file that can be written.
    if (process.platform !== 'win32') assert.equal(statSync(shelf).mode & 0o777, 0o644)
    const before = raw()
    writeFileSync(file, JSON.stringify({ ...guide, name: 'RENE\u0301E', role: 'Different' }))
    assert.match(approve().stderr, /already exists/)
    assert.equal(run('--remove', 'absent').status, 1)
    assert.equal(raw(), before)
    assert.equal(run('--remove', 'Renée').status, 0)
    assert.deepEqual(readShelf(JSON.parse(raw())), [])
    assert.deepEqual(readdirSync(directory).sort(), ['catalog.json', 'pack.json'])
  }
)

test(
  'a competing writer, invalid pack, unreadable shelf or a full collection must not alter the catalog',
  cliTimeout,
  (t) => {
    const { approve, raw, file, directory, shelf } = fixture(t)
    const lock = join(directory, '.catalog.json.lock')
    writeFileSync(lock, 'another writer')
    assert.match(approve().stderr, /locked/)
    assert.equal(readFileSync(lock, 'utf8'), 'another writer')
    unlinkSync(lock)
    for (const bad of ['{', JSON.stringify({ ...guide, endpoint: 'https://example.com' }), 'x'.repeat(8193)]) {
      writeFileSync(file, bad)
      assert.equal(approve().status, 1)
      assert.equal(raw(), '[]')
    }
    writeFileSync(file, JSON.stringify(guide))
    const full = Array.from({ length: limit }, (_, i) => ({ ...guide, name: 'Coach ' + i }))
    for (const original of ['invalid', JSON.stringify([guide, guide]), JSON.stringify(full)]) {
      writeFileSync(shelf, original)
      assert.equal(approve().status, 1)
      assert.equal(raw(), original)
    }
  }
)
