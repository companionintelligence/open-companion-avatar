// Asset preparation only. See README.md here for the CC0 inputs and UV convention.
import { readFileSync, writeFileSync } from 'node:fs'
import { Buffer } from 'node:buffer'
import { argv } from 'node:process'
import { createRequire } from 'node:module'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const sharp = createRequire(import.meta.url)('sharp')
const [assets, mesh] = argv.slice(2)
if (!mesh) throw new Error('Usage: node bake.mjs /unpacked/system/pack /path/to/hm08/base.obj')
const root = fileURLToPath(new URL('.', import.meta.url))
const size = 2048
const raw = { width: size, height: size, channels: 3 }

// Select only UV islands needed for clothed humans. Work in rest-space decimetres.
// A small gutter per face preserves filtering at the seams of the original atlas.
function exposedSkin(obj) {
  const mask = new Uint8Array(size * size)
  const points = []
  const uv = []
  let body = false
  for (const line of obj.split(/\r?\n/)) {
    const [op, ...vals] = line.trim().split(/\s+/)
    if (op === 'v') points.push(vals.map(Number))
    if (op === 'vt') uv.push([+vals[0] * size, (1 - +vals[1]) * size])
    if (op === 'g') body = vals[0] === 'body'
    if (!body || op !== 'f') continue
    const corners = vals.map((v) => v.split('/').map(Number))
    if (
      !corners.some(([index]) => {
        const [x, y] = points[index - 1]
        return y > 4.43 || (Math.abs(x) > 1.55 && y > 0) || y < -1.85
      })
    )
      continue
    const us = corners.map(([, index]) => uv[index - 1][0])
    const vs = corners.map(([, index]) => uv[index - 1][1])
    const x0 = Math.max(0, Math.floor(Math.min(...us)) - 5)
    const y0 = Math.max(0, Math.floor(Math.min(...vs)) - 5)
    const x1 = Math.min(size, Math.ceil(Math.max(...us)) + 5)
    const y1 = Math.min(size, Math.ceil(Math.max(...vs)) + 5)
    for (let y = y0; y < y1; y++) mask.fill(1, y * size + x0, y * size + x1)
  }
  if (!mask[956 * size + 1720]) throw new Error('Missing hm08 face UVs')
  return mask
}

// Derive fine surface relief from local contrast. Only the interior of the
// portrait UV island receives detail. Keep the rest flat, including all seams.
function faceNormals(rgb) {
  const normal = Buffer.alloc(size * size * 3, Buffer.from([128, 128, 255]))
  const lum = new Float32Array(size * size)
  const relief = new Float32Array(size * size)
  for (let y = 825; y <= 1295; y++) {
    for (let x = 1450; x <= 2005; x++) {
      const p = y * size + x,
        i = 3 * p
      lum[p] = Math.log(48 + rgb[i] * 0.4 + rgb[i + 1] * 0.5 + rgb[i + 2] * 0.1)
    }
  }
  for (let y = 829; y <= 1291; y++) {
    for (let x = 1454; x <= 2001; x++) {
      const p = y * size + x
      // High pass removes painted light falloff and gross features the mesh models.
      let avg = 0
      for (const offset of [1, size, 1 + size, 1 - size]) {
        avg += lum[p - 3 * offset] + lum[p + 3 * offset]
      }
      relief[p] = lum[p] - avg / 8
    }
  }
  for (let y = 834; y <= 1286; y++) {
    for (let x = 1460; x <= 1995; x++) {
      const p = y * size + x
      const distance = Math.hypot((x - 1727) / 260, (y - 1058) / 220)
      const fade = Math.min(1, Math.max(0, (1 - distance) * 5))
      if (!fade) continue
      // The OBJ's v runs up. These are tangent-space OpenGL normals.
      const dx = fade * 0.44 * Math.tanh(6 * (relief[p - 1] - relief[p + 1]))
      const dy = fade * 0.44 * Math.tanh(6 * (relief[p + size] - relief[p - size]))
      const k = 127 / Math.hypot(dx, dy, 1)
      normal[3 * p] = Math.round(128 + dx * k)
      normal[3 * p + 1] = Math.round(128 + dy * k)
      normal[3 * p + 2] = Math.round(128 + k)
    }
  }
  return normal
}

const mask = exposedSkin(readFileSync(mesh, 'utf8'))
const names = []
for (const age of ['young', 'middleage', 'old']) {
  for (const type of ['african', 'asian', 'caucasian']) {
    for (const style of ['female', 'male']) names.push([age, type, style].join('_'))
  }
}
const maps = {}
for (const name of names) {
  const dir = resolve(assets, 'skins', name)
  const source = readFileSync(join(dir, name + '.mhmat'), 'utf8')
  if (!/explicitly released as CC0/.test(source)) throw new Error('Unexpected license for ' + name)
  const map = source.match(/^diffuseTexture\s+([a-z0-9_]+\.png)\s*$/m)?.[1]
  if (!map) throw new Error('Missing diffuse texture for ' + name)
  const { data, info } = await sharp(join(dir, map)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  if (info.width !== size || info.height !== size || info.channels !== 3) throw new Error('Unexpected size for ' + name)
  // Base colour for unneeded regions from a small patch of temple.
  const fill = [0, 0, 0]
  for (let y = 1170; y < 1186; y++)
    for (let x = 1650; x < 1666; x++) {
      for (let c = 0; c < 3; c++) fill[c] += data[(y * size + x) * 3 + c] / 256
    }
  // Spend the bitrate close to the camera. Suppress source noise on limbs
  // but keep the original unfiltered samples across the entire facial UV.
  const filtered = await sharp(data, { raw }).blur(1.35).raw().toBuffer()
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) {
      for (let c = 0; c < 3; c++) data[3 * p + c] = Math.round(fill[c])
    } else if (p % size < 1430 || p < 800 * size || p > 1310 * size) {
      for (let c = 0; c < 3; c++) data[3 * p + c] = filtered[3 * p + c]
    }
  }
  async function jpg(bytes) {
    const encoded = await sharp(bytes, { raw })
      .jpeg({ quality: 91, chromaSubsampling: '4:4:4', mozjpeg: true })
      .toBuffer()
    return 'data:image/jpeg;base64,' + encoded.toString('base64')
  }
  maps[name] = await jpg(data)
  maps[name + '.normal'] = await jpg(faceNormals(data))
}
writeFileSync(join(root, 'maps.json'), JSON.stringify(maps) + '\n')
