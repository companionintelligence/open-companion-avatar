import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import ts from 'typescript'
import { inspect } from './inspect_external.mjs'
import { reduceGaussians } from './reduce_gaussians.mjs'

// Execute the real dependency-free browser decoder on Node 20 as well as newer Node.
const source = new URL('../packages/core/src/components/scene/splats/gaussian.ts', import.meta.url)
const js = ts.transpileModule(readFileSync(source, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
}).outputText
const { decodeSplats, MAX_SPLATS } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
const dir = mkdtempSync(join(tmpdir(), 'gaussian-preview-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const input = join(dir, 'master.ply')
const fields = 'opacity f_rest_0 f_dc_2 f_dc_1 f_dc_0 x y z rot_2 rot_0 rot_3 rot_1 scale_0 scale_1 scale_2'.split(' ')

function fixture(vertices, count = vertices.length) {
  const header = [
    'ply',
    'format binary_little_endian 1.0',
    'comment synthetic test',
    'element vertex ' + count,
    ...fields.map((name) => 'property float ' + name),
    'end_header',
    ''
  ].join('\r\n')
  const record = Buffer.alloc(vertices.length * fields.length * 4)
  vertices.forEach((vertex, row) => {
    const values = { rot_0: 1, f_dc_0: 1, f_rest_0: -0.5, scale_1: Math.log(2), ...vertex }
    fields.forEach((name, column) => record.writeFloatLE(values[name] ?? 0, (row * fields.length + column) * 4))
  })
  writeFileSync(input, header)
  writeFileSync(input, Buffer.alloc(count * fields.length * 4, record), { flag: 'a' })
}

function decode(path) {
  const data = readFileSync(path)
  return decodeSplats(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), 'ply')
}

test('spatial selection keeps distant detail and the highest opacity in each cell', () => {
  fixture([
    { x: -10, opacity: -4 },
    { x: -9, opacity: 0 },
    { x: 8, opacity: 1 },
    { x: 10, opacity: 4 }
  ])
  const out = join(dir, 'small.ply')
  const again = join(dir, 'repeat.ply')
  reduceGaussians(input, out, 2)
  reduceGaussians(input, again, 2)
  assert.deepEqual(readFileSync(out), readFileSync(again))
  assert.equal(readFileSync(out).includes('f_rest_0'), false)
  const splats = decode(out)
  assert.deepEqual([...splats.centers], [-9, 0, 0, 10, 0, 0])
  assert.deepEqual([...splats.rotations.slice(0, 4)], [0, 0, 0, 1])
  assert.deepEqual([...splats.scales.slice(0, 3)], [1, 2, 1])
  assert.deepEqual([...splats.colors.slice(0, 4)], [199, 128, 128, 128])
  assert.equal(inspect(out).kind, 'gaussian-ply')
})

test('the default budget handles repeated samples across blocks and feeds the scene decoder', () => {
  fixture([{ x: 5 }], MAX_SPLATS + 1)
  assert.equal(inspect(input).blockers.length, 1)
  const out = join(dir, 'budget.ply')
  const result = reduceGaussians(input, out)
  assert.equal(result.count, MAX_SPLATS)
  assert.ok(result.bytes < 128 * 1024 * 1024)
  assert.equal(decode(out).count, MAX_SPLATS)
  assert.deepEqual(inspect(out).blockers, [])
})

test('invalid input fails before writing, including bad rows that would have been discarded', () => {
  const out = join(dir, 'reject.ply')
  for (const invalid of [{ x: NaN }, { z: Infinity }, { scale_1: 100 }, { rot_0: 0 }, { x: 1e7 }]) {
    fixture([{ opacity: 1 }, { opacity: -8, ...invalid }])
    assert.throws(() => reduceGaussians(input, out, 1), /Gaussian/)
    assert.equal(existsSync(out), false)
  }
  fixture([{}])
  for (const limit of [0, Infinity, -3, 1.5, MAX_SPLATS + 1])
    assert.throws(() => reduceGaussians(input, out, limit), /limit/)
  const before = readFileSync(input)
  assert.throws(() => reduceGaussians(input, input), { code: 'EEXIST' })
  assert.deepEqual(readFileSync(input), before)
  writeFileSync(input, before.subarray(0, -1))
  assert.throws(() => reduceGaussians(input, out), /length/)
  assert.equal(existsSync(out), false)
})

test('unsupported PLY layouts never create a preview', () => {
  fixture([{}])
  const raw = readFileSync(input).toString('latin1')
  const out = join(dir, 'bad-layout.ply')
  for (const [from, to] of [
    ['little_endian', 'big_endian'],
    ['opacity', 'other'],
    ['rot_0', 'rot_1'],
    ['float x', 'int x'],
    ['end_header', 'element face 1\nend_header']
  ]) {
    writeFileSync(input, raw.replace(from, to), 'latin1')
    assert.throws(() => reduceGaussians(input, out))
    assert.equal(existsSync(out), false)
  }
})
