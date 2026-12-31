import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { filesFor } from './pack.mjs'
import { preparePlan } from './prepare.mjs'

const sdk = new URL('../../apps/web/public/pocket-sdk/', import.meta.url)
const entry = fileURLToPath(new URL('prepare.mjs', import.meta.url))
const lock = JSON.parse(await readFile(new URL('assets.lock.json', import.meta.url), 'utf8'))
const run = (...args) => spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8', timeout: 10000 })

test('the local SDK, notices, exact catalog and thumbnails match their hashes without downloading models', async () => {
  const checked = run()
  assert.equal(checked.status, 0, checked.stderr)
  const files = await readdir(sdk, { recursive: true, withFileTypes: true })
  assert.equal(files.filter(entry => entry.isFile()).length, Object.keys(lock.bundled).length)
  for (const name of ['LICENSE', 'NOTICE', 'CREDIT.md', 'MODEL-LICENSE.md', 'THIRD_PARTY.md']) {
    assert.ok(lock.bundled[name])
  }
  assert.ok(Object.values(lock.bundled).reduce((sum, [size]) => sum + size, 0) < 5_000_000)
})

test('every character has a thumbnail, matching SDK head pair, full picture and default voice', async () => {
  const chars = JSON.parse(await readFile(new URL('characters.json', sdk), 'utf8'))
  const js = await readFile(new URL('pocket-avatar.js', sdk), 'utf8')
  assert.equal(Object.keys(chars).length, 38)
  for (const [id, { name, voice }] of Object.entries(chars)) {
    assert.ok(name)
    assert.ok(lock.bundled[`people/${id}.jpg`])
    assert.ok(lock.assets[`people/${id}-big.jpg`])
    // Four characters mix two prerecorded voice embeddings.
    for (const part of voice.split('@')[0].split('+')) {
      assert.ok(Object.keys(lock.assets).some(path => path.startsWith(`speech/${part}-`) && path.endsWith('.bin')), part)
    }
    const pair = Object.keys(lock.assets).filter(path => path.startsWith(`photo/m/${id}-`))
    assert.equal(pair.length, 2)
    for (const path of pair) {
      assert.ok(js.includes(path), path)
      assert.ok(js.includes(lock.assets[path][1]), path)
    }
  }
  assert.ok(lock.assets['makers/brain/LFM2.5-VL-450M-ONNX/LICENSE'])
  for (const path of Object.keys(lock.assets)) {
    const [, hash, source] = lock.assets[path]
    assert.match(hash, /^[0-9a-f]{64}$/)
    assert.match(lock.sources[source], /^https:\/\//)
    assert.ok(!lock.sources[source].includes('/main/'))
  }
})

test('stage and verify use the same text dependencies as the Vite pack', () => {
  const folder = join(tmpdir(), 'pocket-sdk')
  const full = Object.entries({ ...lock.bundled, ...lock.assets })
  const renderer = full.filter(([name]) => !name.startsWith('makers/brain/'))
  assert.deepEqual(preparePlan([]).files, Object.entries(lock.bundled))
  for (const mode of ['--stage', '--verify']) {
    assert.deepEqual(preparePlan([mode, folder, '--text-only']), {
      folder, download: mode === '--stage', files: filesFor('text')
    })
    assert.deepEqual(preparePlan([mode, folder]).files, renderer)
    assert.deepEqual(preparePlan([mode, folder, '--with-vlm']).files, full)
    assert.throws(() => preparePlan([mode, folder, '--with-vlm', '--text-only']), /either --text-only or --with-vlm/)
  }
  assert.throws(() => preparePlan(['--text-only']), /--stage PATH or --verify PATH/)
})

test('verification rejects stale bytes and conflicting targets without modifying them', async t => {
  const root = await mkdtemp(join(tmpdir(), 'pocket-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dest = join(root, 'pocket-sdk')
  const wrong = run('--stage', dest, '--verify', dest)
  assert.notEqual(wrong.status, 0)
  assert.deepEqual(await readdir(root), [])
  const standalone = run('--with-vlm')
  assert.notEqual(standalone.status, 0)
  const invalid = run('--stage', root)
  assert.notEqual(invalid.status, 0)
  assert.deepEqual(await readdir(root), [])
  const paths = ['CREDIT.md', 'LICENSE', 'MODEL-LICENSE.md', 'NOTICE']
  await mkdir(dest)
  for (const name of paths) await writeFile(join(dest, name), Buffer.alloc(lock.bundled[name][0]))
  const checked = run('--verify', dest)
  assert.notEqual(checked.status, 0)
  assert.match(checked.stderr, /SHA-256 mismatch/)
  assert.deepEqual((await readdir(dest)).sort(), paths)
})
