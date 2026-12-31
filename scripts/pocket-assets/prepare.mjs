// Offline by default. Stage only pinned runtime data into an external static root.
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { link, lstat, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const repo = fileURLToPath(new URL('../../', import.meta.url))
const bundled = join(repo, 'apps/web/public/pocket-sdk')
const lock = JSON.parse(await readFile(new URL('assets.lock.json', import.meta.url), 'utf8'))

// Refuse stale bytes or symlinks instead of replacing anything already on disk.
async function check(path, [size, hash]) {
  const info = await lstat(path).catch(e => {
    if (e.code !== 'ENOENT') throw e
  })
  if (!info) return false
  if (!info.isFile() || info.size !== size) throw Error(`Unexpected file or size at ${path}`)
  const digest = createHash('sha256')
  for await (const part of createReadStream(path)) digest.update(part)
  if (digest.digest('hex') !== hash) throw Error(`SHA-256 mismatch at ${path}`)
  return true
}

async function stage(root, name, record, download) {
  const target = join(root, name)
  if (download) await mkdir(dirname(target), { recursive: true })
  if (await realpath(dirname(target)) !== dirname(target)) throw Error(`Linked directory for ${name}`)
  if (await check(target, record)) return
  if (!download) throw Error(`Missing ${target}`)
  const [size, , source, upstream = name] = record
  const temp = await mkdtemp(join(dirname(target), '.pending-'))
  const file = join(temp, 'file')
  try {
    let stream
    if (source) {
      const url = new URL(upstream, lock.sources[source])
      if (url.protocol !== 'https:' || !url.href.startsWith(lock.sources[source])) throw Error(`Invalid URL for ${name}`)
      const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(180000) })
      if (!response.ok || !response.url.startsWith('https:')) throw Error(`${name} returned ${response.status}`)
      stream = response.body
    } else {
      stream = createReadStream(join(bundled, name))
    }
    let bytes = 0
    await pipeline(stream, async function* (parts) {
      for await (const part of parts) {
        bytes += part.length
        if (bytes > size) throw Error(`Oversized response for ${name}`)
        yield part
      }
    }, createWriteStream(file, { flags: 'wx' }))
    await check(file, record)
    await link(file, target)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

async function run() {
  const { values } = parseArgs({ options: {
    stage: { type: 'string' },
    verify: { type: 'string' },
    'with-vlm': { type: 'boolean' },
  } })
  const folder = values.stage ?? values.verify
  if ((values.stage != null && values.verify != null) || (!folder && values['with-vlm'])) {
    throw Error('Use either --stage PATH or --verify PATH, optionally with --with-vlm')
  }
  const download = values.stage != null
  const paths = { ...lock.bundled }
  if (folder != null) {
    if (basename(resolve(folder)) !== 'pocket-sdk') throw Error('Choose a destination ending in /pocket-sdk')
    if (resolve(folder).startsWith(repo)) throw Error('Stage outside the repository')
    if (download) await mkdir(folder, { recursive: true })
    for (const [name, record] of Object.entries(lock.assets)) {
      if (values['with-vlm'] || !name.startsWith('makers/brain/')) paths[name] = record
    }
  }
  const root = await realpath(folder ?? bundled)
  if (folder != null && root.startsWith((await realpath(repo)) + sep)) throw Error('Stage outside the repository')
  const queue = Object.entries(paths)
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let item; (item = queue.shift());) {
      const [name, record] = item
      if (!/^[a-zA-Z0-9._/-]+$/.test(name) || name.startsWith('/') || name.includes('..')) throw Error('Invalid lock path')
      try {
        await stage(root, name, record, download)
      } catch (e) {
        queue.length = 0
        throw e
      }
    }
  }))
  const total = Object.values(paths).reduce((sum, [size]) => sum + size, 0)
  console.log(`Verified ${Object.keys(paths).length} files (${total} bytes) in ${root}`)
}

run().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
