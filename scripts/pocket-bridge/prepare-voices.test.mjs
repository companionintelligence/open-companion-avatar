// Exercise the actual CLI in an isolated fixture with fabricated binary16 packs.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync,
  statSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'

function fixture(t, nonfinite = false) {
  const temp = mkdtempSync(join(tmpdir(), 'pocket-voices-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const repo = join(temp, 'repo')
  const cli = join(repo, 'scripts/pocket-bridge/prepare-voices.mjs')
  const lock = join(repo, 'scripts/pocket-assets/assets.lock.json')
  const mirror = join(temp, 'pocket-sdk')
  const speech = join(mirror, 'speech')
  const out = join(temp, 'private', 'voices')
  for (const directory of [dirname(cli), dirname(lock), speech]) mkdirSync(directory, { recursive: true })
  copyFileSync(new URL('prepare-voices.mjs', import.meta.url), cli)

  const assets = {}
  let last
  for (const id of ['af_heart', 'am_michael']) {
    const raw = Buffer.alloc(510 * 256 * 2)
    raw.writeUInt16LE(id === 'af_heart' ? 0x3c00 : 0xc000, 0) // 1, -2
    raw.writeUInt16LE(0x0001, 2) // smallest positive subnormal
    raw.writeUInt16LE(0x8000, 4) // negative zero
    raw.writeUInt16LE(nonfinite ? 0x7c00 : 0x7bff, raw.length - 2) // infinity, max finite
    const hash = createHash('sha256').update(raw).digest('hex')
    const key = `speech/${id}-${hash.slice(0, 8)}.bin`
    assets[key] = [raw.length, hash, 'pocket']
    last = join(mirror, key)
    writeFileSync(last, raw)
  }
  writeFileSync(lock, JSON.stringify({ assets }))
  const run = (destination = out, from = mirror) => spawnSync(
    process.execPath, [cli, '--mirror', from, '--out', destination], { encoding: 'utf8', timeout: 10000 }
  )
  return { temp, repo, speech, out, last, run }
}

test('converts both styles to 510x256 float32 LE, accepts both mirror roots and preserves private modes', t => {
  const { temp, out, speech, run } = fixture(t)
  const first = run()
  assert.equal(first.status, 0, first.stderr)
  assert.deepEqual(readdirSync(out).sort(), ['af_heart.bin', 'am_michael.bin'])
  if (process.platform !== 'win32') assert.equal(statSync(out).mode & 0o777, 0o700)
  const second = join(temp, 'second')
  assert.equal(run(second, speech).status, 0)
  for (const [name, value] of [['af_heart.bin', 1], ['am_michael.bin', -2]]) {
    const file = join(out, name)
    const data = readFileSync(file)
    assert.deepEqual(data, readFileSync(join(second, name)))
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
    assert.equal(data.length, 522240)
    assert.equal(data.readFloatLE(0), value)
    assert.equal(data.readFloatLE(4), 2 ** -24)
    assert.equal(data.readFloatLE(8), -0)
    assert.equal(data.readFloatLE(data.length - 4), 65504)
  }
})

test('rejects bad length, wrong digest and non-finite samples before writing either voice', t => {
  const { run, out, last } = fixture(t)
  const data = readFileSync(last)
  writeFileSync(last, data.subarray(2))
  assert.match(run().stderr, /length/)
  data[0] ^= 1
  writeFileSync(last, data)
  assert.match(run().stderr, /SHA-256 mismatch/)
  assert.equal(existsSync(dirname(out)), false)
  const invalid = fixture(t, true)
  assert.match(invalid.run().stderr, /Non-finite/)
  assert.equal(existsSync(invalid.out), false)
})

test('refuses existing directories and repository paths including symlink aliases', t => {
  const { run, repo, temp, out } = fixture(t)
  mkdirSync(out, { recursive: true })
  const sentinel = join(out, 'af_heart.bin')
  writeFileSync(sentinel, 'keep')
  assert.match(run().stderr, /already exists/)
  assert.equal(readFileSync(sentinel, 'utf8'), 'keep')
  assert.match(run(join(repo, 'cache', 'voices')).stderr, /outside the repository/)
  const alias = join(temp, 'checkout')
  symlinkSync(repo, alias, process.platform === 'win32' ? 'junction' : 'dir')
  assert.match(run(join(alias, 'cache', 'voices')).stderr, /outside the repository/)
  assert.equal(existsSync(join(repo, 'cache')), false)
})
