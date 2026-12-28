// Shared by the offline inspector and the browser. Accept the small, static
// subset written by SnapHead's glb.py, dermis/export.py and groom/delivery.py.
export const maxHeadBytes = 64 * 1024 ** 2
const invalid = 'Choose a static SnapHead GLB with embedded PNG textures.'
function check(value, message = invalid) {
  if (!value) throw Error(message)
}
function list(values, limit) {
  check(Array.isArray(values) && values.length > 0 && values.length <= limit)
  return values
}
function fields(obj, keys) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj))
  const allowed = keys.split(' ')
  check(Object.keys(obj).every((key) => allowed.includes(key)))
}
function index(values, id) {
  check(Number.isInteger(id) && id >= 0 && id < values.length)
  return values[id]
}
function label(name) {
  check(typeof name === 'string' && name.length > 0 && name.length <= 128)
  check(!Object.hasOwn(Object.prototype, name))
  return name
}
function vector(values, count, low, high) {
  check(
    list(values, count).length === count &&
      values.every((n) => Number.isFinite(n) && n >= low && n <= high),
  )
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let j = 0; j < 8; j++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0)
  return i
})

// Imported PNGs use 8-bit samples, contiguous IDAT chunks and no metadata.
// Validate chunk boundaries and checksums without decompressing image data.
function png(bytes) {
  const b = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const word = (at) => b.getUint32(at)
  check(bytes.length >= 57 && word(0) === 0x89504e47 && word(4) === 0x0d0a1a0a)
  check(word(8) === 13 && word(12) === 0x49484452 && bytes[24] === 8)
  check([0, 2, 6].includes(bytes[25]) && bytes[26] === 0 && bytes[27] === 0 && bytes[28] === 0)
  const width = word(16),
    height = word(20)
  check(width > 0 && height > 0 && width <= 8192 && height <= 8192, 'Invalid reference texture size.')
  let count = 0
  for (let p = 8; p + 12 <= bytes.length; ) {
    const size = word(p),
      type = word(p + 4),
      end = p + 8 + size
    check(++count <= 4096 && end + 4 <= bytes.length)
    let crc = 0xffffffff
    for (let i = p + 4; i < end; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255]
    check(~crc >>> 0 === word(end), 'Corrupt reference texture.')
    p = end + 4
    if (type === 0x49454e44) {
      check(count >= 3 && size === 0 && bytes.length - p < 4 && bytes.subarray(p).every((x) => x === 0))
      return { width, height }
    }
    if (count > 1) check(type === 0x49444154 && size > 0)
  }
  throw Error('Incomplete reference texture.')
}

function readContainer(bytes) {
  check(
    bytes.byteLength >= 28 && bytes.byteLength <= maxHeadBytes,
    'Choose a SnapHead GLB up to 64 MiB.',
  )
  const view = new DataView(bytes)
  const word = (i) => view.getUint32(i, true)
  check(
    word(0) === 0x46546c67 && word(4) === 2 && word(8) === bytes.byteLength && word(16) === 0x4e4f534a,
  )
  const end = 20 + word(12)
  check(end % 4 === 0 && end <= 512 * 1024 && end + 8 <= bytes.byteLength)
  check(word(end + 4) === 0x004e4942 && word(end) % 4 === 0 && end + 8 + word(end) === bytes.byteLength)
  let doc
  try {
    doc = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes, 20, word(12))),
    )
  } catch {
    throw Error('Invalid reference GLB metadata.')
  }
  fields(
    doc,
    'asset scene scenes nodes meshes materials accessors textures images samplers buffers bufferViews',
  )
  fields(doc.asset, 'version generator copyright')
  check(doc.asset.version === '2.0' && /^SnapHead \d+\.\d+\.\d+$/.test(label(doc.asset.generator)))
  check(doc.asset.copyright === undefined || typeof doc.asset.copyright === 'string')
  const [buffer] = list(doc.buffers, 1)
  fields(buffer, 'byteLength')
  check(
    Number.isInteger(buffer.byteLength) &&
      buffer.byteLength <= word(end) &&
      buffer.byteLength > word(end) - 4,
  )

  // Offsets increase in exporter order. Views must not alias each other or
  // cause the loader to allocate the same part of the file repeatedly.
  let cursor = 0
  const views = list(doc.bufferViews, 1024).map((v) => {
    fields(v, 'buffer byteLength byteOffset target')
    const { byteLength: size, byteOffset: start = 0 } = v
    check(v.buffer === 0 && Number.isInteger(start) && start >= cursor && start % 4 === 0)
    check(Number.isInteger(size) && size > 0 && start + size <= buffer.byteLength)
    cursor = start + size
    return new Uint8Array(bytes, end + 8 + start, size)
  })
  return { doc, views }
}

function materials(doc, take) {
  let pixels = 0
  const images = list(doc.images, 12).map((im) => {
    fields(im, 'name mimeType bufferView')
    check(im.mimeType === 'image/png')
    const result = png(take(im.bufferView))
    pixels += result.width * result.height
    check(pixels <= 32 * 1024 ** 2, 'Reference textures exceed 32 megapixels.')
    return { name: label(im.name), ...result }
  })
  const [sampler] = list(doc.samplers, 1)
  fields(sampler, 'wrapS wrapT')
  check(sampler.wrapS === 33071 && sampler.wrapT === 33071)
  const sources = new Set()
  for (const t of list(doc.textures, images.length)) {
    fields(t, 'source sampler')
    index(images, t.source)
    check(t.sampler === 0 && !sources.has(t.source))
    sources.add(t.source)
  }
  for (const m of list(doc.materials, 256)) {
    fields(m, 'name doubleSided pbrMetallicRoughness normalTexture occlusionTexture')
    label(m.name)
    check(m.doubleSided === undefined || typeof m.doubleSided === 'boolean')
    const p = m.pbrMetallicRoughness
    fields(p, 'baseColorFactor metallicFactor roughnessFactor baseColorTexture metallicRoughnessTexture')
    if (p.baseColorFactor !== undefined) vector(p.baseColorFactor, 4, 0, 1)
    const { metallicFactor = 0, roughnessFactor = 1 } = p
    vector([metallicFactor, roughnessFactor], 2, 0, 1)
    for (const ref of [
      p.baseColorTexture,
      p.metallicRoughnessTexture,
      m.normalTexture,
      m.occlusionTexture,
    ]) {
      if (ref === undefined) continue
      fields(ref, 'index')
      index(doc.textures, ref.index)
    }
  }
  return images
}

// The exporter writes flat root nodes, one per mesh. Reject children (including
// cycles), duplicate roots, unreferenced nodes, transforms and mesh instances.
function checkScene(doc) {
  const [scene] = list(doc.scenes, 1)
  fields(scene, 'nodes')
  const roots = list(scene.nodes, 256)
  check(doc.scene === 0 && new Set(roots).size === roots.length)
  check(list(doc.nodes, 256).length === roots.length && list(doc.meshes, 256).length === roots.length)
  const unique = new Set()
  for (const id of roots) {
    const node = index(doc.nodes, id)
    fields(node, 'mesh name')
    label(node.name)
    index(doc.meshes, node.mesh)
    unique.add(node.mesh)
  }
  check(unique.size === roots.length)
}

export function inspectSnapHead(bytes) {
  const { doc, views } = readContainer(bytes)
  checkScene(doc)
  function take(id, target) {
    const data = index(views, id)
    check(data && doc.bufferViews[id].target === target)
    views[id] = null
    return data
  }
  const images = materials(doc, take)
  const accessors = list(doc.accessors, 1024)
  check(accessors.length + images.length === views.length)
  function attribute(id, type, components, count, allowColors = false) {
    const a = index(accessors, id)
    fields(a, 'count componentType type bufferView min max normalized')
    check(
      a.type === type &&
        Number.isInteger(a.count) &&
        a.count > 0 &&
        (count === undefined || a.count === count),
    )
    const indices = type === 'SCALAR',
      color = allowColors && a.componentType === 5123 && type === 'VEC4'
    const { normalized = false } = a
    check(a.componentType === (indices ? 5125 : color ? 5123 : 5126) && normalized === color)
    const data = take(a.bufferView, indices ? 34963 : 34962)
    const ArrayType = indices ? Uint32Array : color ? Uint16Array : Float32Array
    check(data.byteLength === a.count * components * ArrayType.BYTES_PER_ELEMENT)
    const values = new ArrayType(bytes, data.byteOffset, a.count * components)
    if (ArrayType === Float32Array) {
      for (const n of values) check(Number.isFinite(n) && Math.abs(n) <= 16)
    }
    if (a.min !== undefined || a.max !== undefined) {
      vector(a.min, components, -16, 16)
      vector(a.max, components, -16, 16)
      check(a.min.every((x, i) => x <= a.max[i]))
    }
    return values
  }
  let vertices = 0,
    triangles = 0
  const meshes = doc.meshes.map((m) => {
    fields(m, 'name primitives')
    const [p] = list(m.primitives, 1)
    fields(p, 'attributes material indices mode')
    check(p.mode === undefined || p.mode === 4)
    const mat = index(doc.materials, p.material)
    const a = p.attributes
    fields(a, 'POSITION NORMAL TEXCOORD_0 TANGENT COLOR_0')
    const count = attribute(a.POSITION, 'VEC3', 3).length / 3
    attribute(a.NORMAL, 'VEC3', 3, count)
    if (a.TEXCOORD_0 !== undefined) attribute(a.TEXCOORD_0, 'VEC2', 2, count)
    if (a.TANGENT !== undefined) attribute(a.TANGENT, 'VEC4', 4, count)
    if (a.COLOR_0 !== undefined) {
      const c = index(accessors, a.COLOR_0)
      check(c?.type === 'VEC3' || c?.type === 'VEC4')
      attribute(a.COLOR_0, c.type, c.type === 'VEC3' ? 3 : 4, count, true)
    }
    const pbr = mat.pbrMetallicRoughness
    if (m.name === 'Skin') check(pbr.baseColorTexture)
    if (
      pbr.baseColorTexture ||
      pbr.metallicRoughnessTexture ||
      mat.normalTexture ||
      mat.occlusionTexture
    )
      check(a.TEXCOORD_0 !== undefined)
    const indices = attribute(p.indices, 'SCALAR', 1)
    check(indices.length % 3 === 0)
    for (const id of indices) check(id < count)
    vertices += count
    triangles += indices.length / 3
    check(vertices <= 1_000_000 && triangles <= 1_800_000, 'Reference mesh exceeds the viewer limit.')
    return {
      name: label(m.name),
      vertices: count,
      triangles: indices.length / 3,
      tangents: a.TANGENT !== undefined,
    }
  })
  check(meshes.some((m) => m.name === 'Skin') && views.every((v) => v === null))
  return {
    generator: doc.asset.generator,
    byteLength: bytes.byteLength,
    meshCount: meshes.length,
    vertices,
    triangles,
    skins: 0,
    joints: 0,
    morphTargets: 0,
    animations: 0,
    meshes,
    images,
  }
}
