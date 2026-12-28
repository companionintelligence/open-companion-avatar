import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, openSync, readSync, writeFileSync } from 'node:fs'
import { inspectSnapHead, maxHeadBytes } from './snapHead.mjs'

// Only read ordinary local files. Allocate once, after applying the size cap.
function local(path) {
  if (/^(?:[a-z][a-z+.-]+:|[\\/]{2})/i.test(path)) throw Error('Supply a local file path.')
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const info = fstatSync(fd)
    if (!info.isFile() || !info.size || info.size > maxHeadBytes)
      throw Error('Expected a local file up to 64 MiB.')
    const buf = Buffer.alloc(info.size)
    for (let offset = 0; offset < info.size; ) {
      const n = readSync(fd, buf, offset, info.size - offset, offset)
      if (!n) throw Error('File shortened during inspection.')
      offset += n
    }
    return buf
  } finally {
    closeSync(fd)
  }
}

// SnapHead writes stored, aligned entries. List the archive without extracting
// files, parsing scene content or following any references in the USD layer.
function listUSDZ(buf) {
  const entries = []
  const end = buf.length - 22
  const check = (condition) => {
    if (!condition) throw Error('Expected a SnapHead USDZ archive.')
  }
  check(end > 0 && buf.readUInt32LE(end) === 0x06054b50)
  let at = buf.readUInt32LE(end + 16)
  const count = buf.readUInt16LE(end + 10)
  check(count > 0 && count <= 32 && at + buf.readUInt32LE(end + 12) === end)
  for (let i = 0; i < count; i++) {
    check(at + 46 <= end && buf.readUInt32LE(at) === 0x02014b50 && buf.readUInt16LE(at + 10) === 0)
    const n = buf.readUInt16LE(at + 28)
    const name = buf.toString('utf8', at + 46, at + 46 + n)
    const pos = buf.readUInt32LE(at + 42)
    check(pos + 30 + n <= at && buf.readUInt32LE(pos) === 0x04034b50 && buf.readUInt16LE(pos + 26) === n)
    check(/^[\w.-]+\.(?:usda|png)$/i.test(name) && buf.toString('utf8', pos + 30, pos + 30 + n) === name)
    entries.push(name)
    at += 46 + n + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32)
  }
  check(at === end)
  return entries
}

try {
  const [glb, usdz, ...extra] = process.argv.slice(2)
  if (!glb || extra.length) throw Error('Usage: node inspect-snaphead.mjs HEAD.glb [HEAD.usdz]')
  const file = local(glb)
  const report = {
    sha256: createHash('sha256').update(file).digest('hex'),
    ...inspectSnapHead(file.buffer),
    ...(usdz ? { usdzEntries: listUSDZ(local(usdz)) } : {}),
  }
  writeFileSync(1, JSON.stringify(report, null, 2) + '\n')
} catch (error) {
  writeFileSync(2, JSON.stringify({ error: error.message }) + '\n')
  process.exitCode = 1
}
