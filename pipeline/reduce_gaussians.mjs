#!/usr/bin/env node
// Graphdeco / OpenPersonGS PLY → static local scene. Keep the source master for
// viewers that support view-dependent colour. This tool never builds a face rig.
import { closeSync, fstatSync, openSync, readSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { gaussianFields, plyLayout } from './inspect_external.mjs'

const maxPoints = 500_000
const rowBytes = 4 * gaussianFields.length
const check = (ok, message) => {
  if (!ok) throw new Error(message)
}

// Retain a high-opacity sample in each occupied cell. Split the longest cell
// dimension first so flat, thin and elongated subjects don't waste most bins.
// Fill the remaining budget with opacity maxima over equally populated groups
// of unselected rows, keeping more samples where the source has finer detail.
function choose(data, lo, hi, limit) {
  const count = data.length / 4
  const keep = new Uint8Array(count)
  if (count === limit) return keep.fill(1)
  const span = hi.map((x, i) => x - lo[i])
  const bins = [1, 1, 1]
  let cells = 1
  while (cells * 2 <= limit) {
    let axis = 0
    for (let i = 1; i < 3; i++) if (span[i] / bins[i] > span[axis] / bins[axis]) axis = i
    if (!span[axis]) break
    bins[axis] *= 2
    cells *= 2
  }
  const winners = new Int32Array(cells).fill(-1)
  const better = (a, b) => b === -1 || data[4 * a + 3] > data[4 * b + 3]
  for (let row = 0; row < count; row++) {
    let cell = 0
    for (let axis = 0; axis < 3; axis++) {
      const t = span[axis] ? (data[4 * row + axis] - lo[axis]) / span[axis] : 0
      cell = cell * bins[axis] + Math.min(bins[axis] - 1, Math.floor(t * bins[axis]))
    }
    if (better(row, winners[cell])) winners[cell] = row
  }
  let used = 0
  for (const row of winners) {
    if (row === -1) continue
    keep[row] = 1
    used++
  }
  const remaining = limit - used
  if (remaining) {
    let best = -1,
      progress = 0
    for (let row = 0; row < count; row++) {
      if (keep[row]) continue
      if (better(row, best)) best = row
      progress += remaining
      if (progress >= count - used) {
        keep[best] = 1
        best = -1
        progress -= count - used
      }
    }
  }
  return keep
}

// Two sequential passes avoid loading a multi-band master into memory. The
// first retains only xyz and opacity. The second copies selected rows in order.
function pack(fd, size, limit) {
  const header = Buffer.alloc(Math.min(size, 16384))
  check(readSync(fd, header, 0, header.length, 0) === header.length, 'Truncated PLY')
  const { columns, points, start, missing } = plyLayout(header, size)
  check(!missing.length, 'Missing 3DGS fields: ' + missing.join(', '))
  check(points <= 8_000_000, 'Input exceeds 8 million Gaussians')
  const offsets = gaussianFields.map((key) => 4 * columns.indexOf(key))
  const stride = columns.length * 4
  const rows = Math.floor((1024 * 1024) / stride)
  const scratch = Buffer.alloc(rows * stride)
  function scan(visit) {
    for (let row = 0; row < points; row += rows) {
      const n = Math.min(rows, points - row)
      check(readSync(fd, scratch, 0, n * stride, start + row * stride) === n * stride, 'Truncated PLY')
      for (let i = 0; i < n; i++) visit(row + i, i * stride)
    }
  }

  const count = Math.min(limit, points)
  const data = new Float32Array(4 * points)
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  scan((row, p) => {
    for (let i = p; i < p + stride; i += 4) {
      if (!Number.isFinite(scratch.readFloatLE(i))) throw new Error('Non-finite value at Gaussian ' + row)
    }
    for (let i = 0; i < 3; i++) {
      const x = scratch.readFloatLE(p + offsets[i])
      const scale = Math.exp(scratch.readFloatLE(p + offsets[7 + i]))
      check(Math.abs(x) <= 1e6 && Math.fround(scale) > 0 && scale <= 1e5, 'Invalid Gaussian position or scale')
      lo[i] = Math.min(lo[i], x)
      hi[i] = Math.max(hi[i], x)
      data[row * 4 + i] = x
    }
    data[row * 4 + 3] = scratch.readFloatLE(p + offsets[6])
    let norm = 0
    for (let i = 10; i < 14; i++) norm += scratch.readFloatLE(p + offsets[i]) ** 2
    check(norm > 0, 'Zero-length Gaussian rotation')
  })
  const keep = choose(data, lo, hi, count)
  const prefix = Buffer.from(
    [
      'ply',
      'format binary_little_endian 1.0',
      'element vertex ' + count,
      ...gaussianFields.map((key) => 'property float ' + key),
      'end_header',
      ''
    ].join('\n')
  )
  const output = Buffer.alloc(prefix.length + count * rowBytes)
  let pos = prefix.copy(output)
  scan((row, p) => {
    if (!keep[row]) return
    for (const offset of offsets) pos = output.writeFloatLE(scratch.readFloatLE(p + offset), pos)
  })
  check(pos === output.length, 'Unexpected output count')
  return { output, points, count }
}

export function reduceGaussians(input, outputFile, limit = maxPoints) {
  check(Number.isInteger(limit) && limit >= 1 && limit <= maxPoints, 'Choose a limit from 1 to 500000')
  check(/\.ply$/i.test(outputFile), 'Choose a new .ply output file')
  const fd = openSync(input, 'r')
  try {
    const before = fstatSync(fd)
    check(before.isFile() && before.size <= 2 ** 31, 'Choose a regular file up to 2 GiB')
    const { output, points, count } = pack(fd, before.size, limit)
    const after = fstatSync(fd)
    check(before.size === after.size && before.ctimeMs === after.ctimeMs, 'Input changed during conversion')
    writeFileSync(outputFile, output, { flag: 'wx', mode: 0o600 })
    return { points, count, bytes: output.length }
  } finally {
    closeSync(fd)
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const args = process.argv.slice(2)
    check(
      args.length === 2 || (args.length === 4 && args[2] === '--limit' && /^\d+$/.test(args[3])),
      'Usage: node pipeline/reduce_gaussians.mjs input.ply output.ply [--limit 100000]'
    )
    const { points, count, bytes } = reduceGaussians(args[0], args[1], args[3] && Number(args[3]))
    console.log(points, '→', count, 'Gaussians ·', bytes, 'bytes · static colour')
    console.log('Open the new PLY in Studio → Settings → Scene → Gaussian scene.')
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
