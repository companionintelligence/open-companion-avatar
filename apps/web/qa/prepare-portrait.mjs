// Node 26 • local conversion only. The output still contains a person's likeness.
//   node apps/web/qa/prepare-portrait.mjs /private/guide.glb /private/new-compact-folder
import { mkdir, lstat, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { SkinnedMesh, Texture } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { sharp } from '../../../scripts/sharp.mjs'
import { writeGlb } from '../../../scripts/avatars/glb.mjs'
import { portraitHead } from '../src/studio/portrait/body.ts'
import { lightRibbons, reduceHead } from '../src/studio/portrait/budget.ts'
import { inspectGLB, mobileProfile } from '../src/studio/portrait/pack.ts'

const names = {
  POSITION: 'position',
  NORMAL: 'normal',
  TEXCOORD_0: 'uv',
  COLOR_0: 'color',
  JOINTS_0: 'skinIndex',
  WEIGHTS_0: 'skinWeight'
}
const types = new Map([
  [Float32Array, 5126],
  [Uint8Array, 5121],
  [Uint16Array, 5123],
  [Uint32Array, 5125]
])
const limit = 96 * 1024 * 1024
async function source(path, max = limit, optional = false) {
  const stat = await lstat(path).catch((err) => {
    if (optional && err.code === 'ENOENT') return
    throw err
  })
  if (!stat) return
  if (!stat.isFile() || stat.size === 0 || stat.size > max)
    throw Error('Invalid or oversized input: ' + basename(path))
  return readFile(path)
}

// Repack attributes in the same order as Studio's renderer. Retain the source
// materials, target names, skin indices and original inverse bind matrices.
// New views deliberately exclude the unused full-detail buffers.
function writer(doc) {
  const parts = []
  let length = 0
  doc.bufferViews = []
  doc.accessors = []
  function view(bytes, target) {
    const pad = Buffer.alloc(-bytes.byteLength & 3)
    const id =
      doc.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.byteLength, target }) - 1
    parts.push(bytes, pad)
    length += bytes.byteLength + pad.length
    return id
  }
  function attr(data, position = false, index = false) {
    const type = ['', 'SCALAR', 'VEC2', 'VEC3', 'VEC4'][data?.itemSize]
    const componentType = types.get(data?.array.constructor)
    if (!data?.isBufferAttribute || !componentType || !type) throw Error('Unsupported V4 accessor')
    const accessor = {
      type,
      componentType,
      count: data.count,
      bufferView: view(
        new Uint8Array(data.array.buffer, data.array.byteOffset, data.array.byteLength),
        index ? 34963 : 34962
      )
    }
    if (data.normalized) accessor.normalized = true
    if (position) {
      const min = [Infinity, Infinity, Infinity],
        max = [-Infinity, -Infinity, -Infinity]
      for (let i = 0; i < data.array.length; i++) {
        const v = data.array[i],
          k = i % 3
        if (!Number.isFinite(v)) throw Error('Invalid vertex')
        min[k] = Math.min(min[k], v)
        max[k] = Math.max(max[k], v)
      }
      Object.assign(accessor, { min, max })
    }
    return doc.accessors.push(accessor) - 1
  }
  return {
    view,
    attr,
    finish() {
      doc.buffers = [{ byteLength: length }]
      doc.asset.extras = { ...doc.asset.extras, companionProfile: mobileProfile }
      return Buffer.concat(parts)
    }
  }
}

async function prepare(path, out, hair) {
  const file = await source(path, limit, hair)
  if (!file) return
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
  const { sizes, prepared } = inspectGLB(bytes)
  if (prepared) throw Error('Choose the original pack instead of a previously prepared copy.')
  // Keep image decoding in the bounded local texture pass below.
  const loader = new GLTFLoader().register(() => ({
    name: 'defer_local_images',
    loadTexture: async () => new Texture()
  }))
  const { scene, parser } = await loader.parseAsync(bytes, '')
  const doc = parser.json
  if (doc.animations?.length || doc.meshes.some((m) => m.primitives.length !== 1))
    throw Error('Expected the original V4 portrait layout.')
  if (!hair) {
    portraitHead(scene)
    await reduceHead(scene)
  }
  const originalViews = doc.bufferViews,
    originalAccessors = doc.accessors,
    start = 28 + file.readUInt32LE(12)
  function slice(id) {
    const part = originalViews[id],
      offset = part.byteOffset ?? 0
    if (part.buffer !== 0 || part.byteStride || offset < 0 || offset + part.byteLength > file.length - start)
      throw Error('Invalid V4 view')
    return file.subarray(start + offset, start + offset + part.byteLength)
  }
  const skin = doc.skins[0],
    matrices = doc.accessors[skin.inverseBindMatrices]
  const { attr, view, finish } = writer(doc)
  const seen = new Set()
  scene.traverse((mesh) => {
    if (!(mesh instanceof SkinnedMesh)) return
    const id = parser.associations.get(mesh)?.meshes
    if (id === undefined || seen.has(id)) throw Error('Expected independent V4 meshes')
    seen.add(id)
    const p = doc.meshes[id].primitives[0]
    // GLTFLoader normalizes skin weights in place. Copy original float
    // weights for the ribbon remap so the runtime normalizes them once.
    if (hair) {
      const source = originalAccessors[p.attributes.WEIGHTS_0]
      if (
        source?.componentType !== 5126 ||
        source.type !== 'VEC4' ||
        source.sparse ||
        source.count !== mesh.geometry.attributes.position.count
      )
        throw Error('Expected V4 ribbon weights.')
      const data = slice(source.bufferView)
      const weights = new Float32Array(
        data.buffer,
        data.byteOffset + (source.byteOffset ?? 0),
        source.count * 4
      )
      if (weights.byteLength + (source.byteOffset ?? 0) > data.byteLength)
        throw Error('Invalid V4 ribbon weights.')
      mesh.geometry.attributes.skinWeight.array.set(weights)
    }
    const g = hair ? lightRibbons(mesh.geometry) : mesh.geometry
    p.indices = attr(g.index, false, true)
    for (const key of Object.keys(p.attributes))
      p.attributes[key] = attr(g.attributes[names[key]], key === 'POSITION')
    for (const [i, target] of (p.targets ?? []).entries()) {
      for (const key of Object.keys(target))
        target[key] = attr(g.morphAttributes[names[key]][i], key === 'POSITION')
    }
  })
  if (seen.size !== doc.meshes.length || (hair && seen.size !== 1))
    throw Error('Expected skinned V4 surfaces')
  skin.inverseBindMatrices =
    doc.accessors.push({ ...matrices, bufferView: view(slice(matrices.bufferView)) }) - 1
  for (const [i, image] of (doc.images ?? []).entries()) {
    let data = slice(image.bufferView)
    if (Math.max(sizes[i].width, sizes[i].height) > 1024)
      data = await sharp(data, { limitInputPixels: 4096 ** 2 })
        .resize(1024, 1024, { fit: 'inside' })
        .png()
        .toBuffer()
    image.bufferView = view(data)
  }
  const target = join(out, basename(path))
  writeGlb(target, doc, finish())
  const check = await readFile(target)
  inspectGLB(check.buffer.slice(check.byteOffset, check.byteOffset + check.byteLength))
}

export async function preparePortrait(path, out) {
  if (!/\.glb$/i.test(path) || /_hair\.glb$/i.test(path)) throw Error('Choose one V4 head GLB.')
  await mkdir(out, { mode: 0o700 })
  await prepare(path, out, false)
  await prepare(path.replace(/\.glb$/i, '_hair.glb'), out, true)
  for (const [file, maximum] of [
    ['skin_gain.txt', 256],
    ['skin_orm.png', 4 * 1024 * 1024]
  ]) {
    const content = await source(join(dirname(path), file), maximum, true)
    if (content) await writeFile(join(out, file), content, { mode: 0o600, flag: 'wx' })
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv.length !== 4)
    throw Error('Usage: node apps/web/qa/prepare-portrait.mjs <private-head.glb> <new-output-directory>')
  await preparePortrait(resolve(process.argv[2]), resolve(process.argv[3]))
}
