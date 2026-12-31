// Node 26. Operates offline on the two locked Pocket Avatar Kokoro styles.
// node scripts/pocket-bridge/prepare-voices.mjs --mirror /path/to/pocket-sdk --out /new/private/voices
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'

const root = realpathSync(new URL('../../', import.meta.url))
const samples = 510 * 256

function outputPath(folder) {
  const requested = resolve(folder)
  let ancestor = dirname(requested)
  while (!existsSync(ancestor)) ancestor = dirname(ancestor)
  const target = resolve(realpathSync(ancestor), relative(ancestor, requested))
  for (const path of [requested, target]) {
    if (path === root || path.startsWith(root + sep)) throw Error('Choose an output directory outside the repository')
  }
  if (existsSync(target)) throw Error('Output already exists. Choose a new private directory')
  return target
}

function style(folder, assets, voice) {
  const matches = Object.keys(assets).filter(key => new RegExp(`^speech/${voice}-[0-9a-f]{8}\\.bin$`).test(key))
  if (matches.length !== 1) throw Error(`Expected one locked ${voice} style`)
  const [key] = matches
  const [size, hash, source] = assets[key]
  if (source !== 'pocket' || size !== samples * 2) throw Error(`Invalid lock entry for ${voice}`)
  const path = join(folder, basename(key))
  const file = lstatSync(path)
  if (!file.isFile() || file.size !== size) throw Error(`Invalid input file or length for ${voice}`)
  const raw = readFileSync(path)
  if (raw.length !== size || createHash('sha256').update(raw).digest('hex') !== hash) {
    throw Error(`SHA-256 mismatch for ${voice}`)
  }

  // The browser pack is binary16 LE. The timed worker reads 510x1x256
  // binary32 LE. Explicit byte order keeps both sides host-independent.
  const input = new DataView(raw.buffer, raw.byteOffset, raw.length)
  const output = Buffer.alloc(samples * 4)
  for (let i = 0; i < samples; i++) {
    const value = input.getFloat16(i * 2, true)
    if (!Number.isFinite(value)) throw Error(`Non-finite style in ${voice}`)
    output.writeFloatLE(value, i * 4)
  }
  return output
}

function run() {
  const { values: { mirror, out } } = parseArgs({ options: {
    mirror: { type: 'string' }, out: { type: 'string' },
  } })
  if (!mirror || !out) throw Error('Provide --mirror /path/to/pocket-sdk --out /new/private/voices')
  if (!DataView.prototype.getFloat16) throw Error('Run this converter with Node 26')
  const target = outputPath(out)
  const folder = basename(resolve(mirror)) === 'speech' ? mirror : join(mirror, 'speech')
  const { assets } = JSON.parse(readFileSync(new URL('../pocket-assets/assets.lock.json', import.meta.url), 'utf8'))
  const voices = ['af_heart', 'am_michael'].map(id => [id, style(folder, assets, id)])

  // Validate the complete pair before making any directories. Exclusive mkdir
  // is the reservation, even if two operators use the same destination.
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 })
  mkdirSync(target, { mode: 0o700 })
  try {
    for (const [id, data] of voices) {
      writeFileSync(join(target, id + '.bin'), data, { mode: 0o600, flag: 'wx' })
    }
  } catch (error) {
    rmSync(target, { recursive: true, force: true })
    throw error
  }
  console.log(`Wrote af_heart.bin and am_michael.bin (${samples * 4} bytes each) to ${target}`)
}

try {
  run()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
