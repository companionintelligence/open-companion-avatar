import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile, realpath, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { filesFor, installPack, pocketPack } from './pack.mjs'

test('keep language model and WASM, omit unused portrait and speech models', () => {
  const text = new Set(filesFor('text').map(([n]) => n))
  assert.ok(text.has('pocket-avatar.js') && text.has('NOTICE'))
  assert.ok(text.has('makers/brain/LFM2.5-VL-450M-ONNX/LICENSE'))
  assert.ok(text.has('makers/brain/LFM2.5-VL-450M-ONNX/onnx/decoder_model_merged_q4f16.onnx_data'))
  for (const target of ['jspi', 'asyncify']) assert.ok(text.has('photo/run/ort-wasm-simd-threaded.' + target + '.wasm'))
  assert.ok(![...text].some((n) => n.startsWith('speech/') || n.startsWith('photo/m/')))
  assert.ok(filesFor('full').length > text.size)
})
test('do not silently build an incomplete or remotely backed pack', () => {
  assert.equal(pocketPack({}).writeBundle, undefined)
  for (const misconfigured of [
    { POCKET_PACK: 'text' },
    { POCKET_PACK: 'invalid' },
    { VITE_POCKET_PACKED: 'true' },
    { POCKET_PACK: 'full', POCKET_MIRROR: process.cwd(), CF_PAGES: '1' }
  ])
    assert.throws(() => pocketPack(misconfigured))
  for (const kind of ['text', 'full']) {
    const { define } = pocketPack({ POCKET_PACK: kind, POCKET_MIRROR: process.cwd() }).config()
    assert.equal(JSON.parse(define['import.meta.env.VITE_POCKET_SELF_HOSTED']), 'true')
    assert.equal(JSON.parse(define['import.meta.env.VITE_POCKET_PACKED']), String(kind === 'full'))
  }
})

test('packed studio has no optional dictation worker, ordinary app keeps its own speech policy', () => {
  const plugin = pocketPack({ POCKET_PACK: 'text', POCKET_MIRROR: process.cwd() })
  const source = '../../../../packages/core/src/services/memory/offlineSpeech'
  const importer = join(process.cwd(), 'apps/web/src/pocket/Studio.tsx').replaceAll('\\', '/')
  assert.equal(
    plugin.resolveId(source, importer),
    join(process.cwd(), 'packages/core/src/services/memory/offlineSpeech.store.ts')
  )
  assert.equal(plugin.resolveId(source, importer.replace('Studio.tsx', 'other.tsx')), null)
  assert.equal(plugin.resolveId('./client', importer), null)
})

test('rejects corrupt bytes and links before a pack is accepted', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'pocket-test-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const src = join(root, 'pocket-sdk')
  const dest = join(root, 'app')
  const [name, [size]] = filesFor('text')[0]
  const first = join(src, name)
  await mkdir(dirname(first), { recursive: true })
  await writeFile(first, Buffer.alloc(size, 1))
  await assert.rejects(installPack('text', src, dest), /Integrity check failed/)
  await assert.rejects(installPack('text', src, root), /separate/)
  if (process.platform !== 'win32') {
    await rm(first)
    await symlink(join(dest, 'pocket-sdk', name), first)
    await assert.rejects(installPack('text', src, dest), /Unsafe source/)
  }
})
