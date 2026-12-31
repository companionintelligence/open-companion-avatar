// Offline, allowlisted Vite builds. Never copy an operator's entire mirror.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, lstat, mkdir, realpath } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep, isAbsolute } from 'node:path'
import lock from './assets.lock.json' with { type: 'json' }

const isLanguageFile = (name) =>
  name.startsWith('makers/brain/') || /^photo\/run\/ort-wasm-simd-threaded\.(asyncify|jspi)\.wasm$/.test(name)

export function filesFor(kind) {
  if (kind !== 'text' && kind !== 'full') throw Error('Use POCKET_PACK=text or POCKET_PACK=full')
  return Object.entries({ ...lock.bundled, ...lock.assets }).filter(
    ([name]) => kind === 'full' || Object.hasOwn(lock.bundled, name) || isLanguageFile(name)
  )
}

export async function installPack(kind, mirror, directory) {
  const files = filesFor(kind)
  const src = await realpath(mirror)
  const out = resolve(directory, 'pocket-sdk')
  if (basename(src) !== 'pocket-sdk' || src === out || out.startsWith(src + sep))
    throw Error('Use a separate pocket-sdk mirror')
  await mkdir(out, { recursive: true })
  const target = await realpath(out)
  if (target !== join(await realpath(directory), 'pocket-sdk') || target === src)
    throw Error('Unsafe Pocket destination')
  for (const [name, [size, sha]] of files) {
    if (isAbsolute(name) || name.includes('..')) throw Error('Unsafe Pocket filename')
    const source = join(src, name),
      dest = join(target, name)
    if ((await realpath(source)) !== source || !(await lstat(source)).isFile()) throw Error('Unsafe source ' + name)
    await mkdir(dirname(dest), { recursive: true })
    if ((await realpath(dirname(dest))) !== dirname(dest)) throw Error('Unsafe destination ' + name)
    const existing = await lstat(dest).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
    if (existing && (!existing.isFile() || existing.nlink > 1)) throw Error('Linked destination ' + name)
    if ((await lstat(source)).size !== size) throw Error('Unexpected size for ' + name)
    await copyFile(source, dest)
    const hash = createHash('sha256')
    for await (const part of createReadStream(dest)) hash.update(part)
    if (hash.digest('hex') !== sha) throw Error('Integrity check failed for ' + name)
  }
  return { count: files.length, bytes: files.reduce((sum, [, [n]]) => sum + n, 0) }
}

export function pocketPack(env = process.env) {
  const kind = env.POCKET_PACK
  const mirror = env.POCKET_MIRROR
  if (!kind) {
    if (env.VITE_POCKET_PACKED === 'true' || env.VITE_POCKET_TEXT_PACKED === 'true')
      throw Error('Use POCKET_PACK and POCKET_MIRROR to bundle Pocket')
    return { name: 'ci-avatar-pocket-disabled' }
  }
  filesFor(kind)
  if (!mirror || !isAbsolute(mirror)) throw Error('Set POCKET_MIRROR to an absolute verified pocket-sdk directory')
  if (env.CF_PAGES) throw Error('Pocket model files exceed the Pages asset limit. Use a host with range support.')
  let dest
  return {
    name: 'ci-avatar-pocket-pack',
    apply: 'build',
    enforce: 'pre',
    resolveId(source, importer) {
      if (importer?.endsWith('/apps/web/src/pocket/Studio.tsx') && source.endsWith('/services/memory/offlineSpeech'))
        return resolve(dirname(importer), source + '.store.ts')
      return null
    },
    config() {
      return {
        define: {
          'import.meta.env.VITE_POCKET_PACKED': JSON.stringify(String(kind === 'full')),
          'import.meta.env.VITE_POCKET_TEXT_PACKED': JSON.stringify(String(kind === 'text')),
          'import.meta.env.VITE_POCKET_SELF_HOSTED': JSON.stringify('true')
        }
      }
    },
    configResolved(config) {
      if (!config.build.ssr) dest = resolve(config.root, config.build.outDir)
    },
    async writeBundle() {
      if (!dest) return
      const { count, bytes } = await installPack(kind, mirror, dest)
      console.log('Pocket ' + kind + ' pack verified (' + count + ' files, ' + bytes + ' bytes)')
    }
  }
}
