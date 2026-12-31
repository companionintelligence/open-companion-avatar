#!/usr/bin/env node
import {
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { basename, dirname, join, resolve } from 'node:path'
import { limit, readPackFile, readShelf } from '../../apps/web/src/studio/format.ts'

const usage =
  'Usage: node scripts/studio/publish.mjs --catalog <file> (--approve <pack.json> | --remove <name>)'
const identity = (name) => name.normalize('NFKC').trim().replace(/ +/g, ' ').toUpperCase()

function read(file, maximum) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > maximum) throw Error('Expected a regular file within the size limit.')
    return new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(fd))
  } finally {
    closeSync(fd)
  }
}

function update(raw, operation, value) {
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    throw Error('Invalid catalog JSON. Start with [] for a new catalog.')
  }
  const shelf = readShelf(data)
  const keys = shelf.map((pack) => identity(pack.name))
  if (new Set(keys).size !== keys.length) throw Error('Resolve duplicate names in the catalog before editing.')
  if (operation === '--remove') {
    const index = keys.indexOf(identity(value))
    if (index < 0) throw Error('No matching guide in this catalog.')
    shelf.splice(index, 1)
  } else {
    const pack = readPackFile(read(value, 8192))
    if (keys.includes(identity(pack.name)))
      throw Error('Guide already exists. Choose another name or remove it first.')
    if (shelf.length >= limit) throw Error('The catalog is full.')
    shelf.push(pack)
  }
  return JSON.stringify(readShelf(shelf), null, 2) + '\n'
}

function run(args) {
  const [flag, file, operation, value] = args
  if (
    args.length !== 4 ||
    flag !== '--catalog' ||
    !file ||
    !['--remove', '--approve'].includes(operation) ||
    !value
  )
    throw Error(usage)
  const catalog = resolve(file)
  const lock = join(dirname(catalog), '.' + basename(catalog) + '.lock')
  const temp = lock + '.' + randomUUID() + '.tmp'
  // Cooperating writers serialize the entire read/validate/write transaction.
  // Never break a lock on a timeout. A crashed writer requires operator review.
  const guard = openSync(lock, 'wx', 0o600)
  let staged = false
  try {
    const raw = read(catalog, 400000)
    const result = update(raw, operation, value)
    const fd = openSync(temp, 'wx', 0o600)
    staged = true
    try {
      writeFileSync(fd, result)
      fchmodSync(fd, 0o644)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    if (read(catalog, 400000) !== raw)
      throw Error('The catalog changed during review. Retry against the latest file.')
    renameSync(temp, catalog)
    staged = false
  } finally {
    closeSync(guard)
    unlinkSync(lock)
    if (staged) unlinkSync(temp)
  }
  console.log('Local Studio catalog updated. No network publication performed.')
}

try {
  run(process.argv.slice(2))
} catch (error) {
  console.error(error.code === 'EEXIST' ? 'Studio catalog locked by another writer.' : error.message)
  process.exitCode = 1
}
