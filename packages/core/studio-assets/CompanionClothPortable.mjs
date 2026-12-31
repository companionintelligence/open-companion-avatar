// CompanionClothPortable.mjs | PolyForm Noncommercial 1.0.0
// Self-contained Studio GLB reader, animation sampler and cloth solver.
// const model = readStudioGLB(await file.arrayBuffer())
// const cloth = createCloth(model)
// const panels = cloth.update(deltaSeconds, worldMatrices)
// Upload panel.positions and panel.normals before the host's skinning pass.
// Matrices are flat column-major arrays in original glTF node order.
const dt = 1 / 60
const maxBytes = 96 * 1024 * 1024
const garments = ['Wolf3D_Outfit_Top', 'Wolf3D_Outfit_Bottom', 'Studio_Cape']
const fabrics = ['Cotton', 'Denim', 'Silk']
const extensions = new Set([
  'KHR_mesh_quantization',
  'KHR_texture_transform',
  'KHR_materials_specular',
  'KHR_materials_ior',
  'KHR_materials_sheen',
  'KHR_materials_anisotropy',
  'KHR_materials_clearcoat',
  'KHR_materials_unlit',
  'VRMC_springBone'
])
const bounded = (x, max) => Number.isFinite(x) && x >= 0 && x <= max
const validIndex = (i, n) => Number.isInteger(i) && i >= 0 && i < n
const finiteTransform = (v) => Number.isFinite(v) && Math.abs(v) < 1e7
const clamp = (x, max = 1) => Math.min(max, Math.max(x, 0))

function requireData(ok, message = 'Invalid Studio garment or solver data.') {
  if (!ok) throw new Error(message)
}

function smooth(x, a, b) {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

function checkPanel(panel, count, cape) {
  const { vertices, inverseMass, particleByVertex: ids, iterations, travel, columns } = panel
  const size = vertices.length
  requireData(
    size > 0 &&
      size <= 8192 &&
      size <= count &&
      validIndex(iterations - 1, 8) &&
      bounded(travel, cape ? 1.5 : 0.05) &&
      (panel.selfCollisionDistance === undefined || bounded(panel.selfCollisionDistance, 0.02)) &&
      ids.length === count &&
      ids.every((i) => validIndex(i, size)) &&
      inverseMass.length === size &&
      inverseMass.every((mass, i) => bounded(mass, 1) && (i >= columns || mass === 0)) &&
      vertices.every((v, i) => validIndex(v, count) && ids[v] === i && (!cape || i === v)) &&
      (cape ? columns === 17 && size === count && size % columns === 0 : columns === 0)
  )
  for (const pairs of [panel.stretchPairs, panel.bendPairs]) {
    requireData(pairs.length <= size * 32 && pairs.length % 2 === 0 && pairs.every((i) => validIndex(i, size)))
  }
}

// Recompute area-weighted normals without allocating per-face objects.
function relight(positions, indices, normals, original) {
  normals.fill(0)
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i],
      b = 3 * indices[i + 1],
      c = 3 * indices[i + 2]
    const ux = positions[b] - positions[a],
      uy = positions[b + 1] - positions[a + 1],
      uz = positions[b + 2] - positions[a + 2]
    const vx = positions[c] - positions[a],
      vy = positions[c + 1] - positions[a + 1],
      vz = positions[c + 2] - positions[a + 2]
    for (let j = i; j < i + 3; j++) {
      const v = 3 * indices[j]
      normals[v] += uy * vz - uz * vy
      normals[v + 1] += uz * vx - ux * vz
      normals[v + 2] += ux * vy - uy * vx
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.sqrt(normals[i] ** 2 + normals[i + 1] ** 2 + normals[i + 2] ** 2)
    for (let k = i; k < i + 3; k++) normals[k] = length > 1e-12 ? normals[k] / length : original[k]
  }
}

// Read the original Studio constraints. No renderer, DOM or network access.
// This intentionally accepts the self-contained Studio subset of binary glTF.
export function readStudioGLB(input) {
  try {
    return parseStudioGLB(input)
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError || error instanceof SyntaxError)
      throw new Error('Invalid Studio GLB layout. Use a complete, unmodified local export.')
    throw error
  }
}

function parseStudioGLB(input) {
  requireData(
    input instanceof ArrayBuffer || input instanceof Uint8Array,
    'Pass GLB bytes as an ArrayBuffer or Uint8Array.'
  )
  requireData(input.byteLength <= maxBytes, 'Choose a GLB up to 96 MiB.')
  const data = input instanceof Uint8Array ? input : new Uint8Array(input)
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const read = (at) => view.getUint32(at, true)
  requireData(
    data.length >= 28 &&
      read(0) === 0x46546c67 &&
      read(4) === 2 &&
      read(8) === data.length &&
      read(16) === 0x4e4f534a &&
      read(12) <= data.length - 28,
    'Expected a binary glTF 2.0 file.'
  )
  const bin = 20 + read(12)
  requireData(read(bin + 4) === 0x004e4942 && read(bin) === data.length - bin - 8)
  requireData(read(12) <= 16 * 1024 * 1024 && bin % 4 === 0, 'Invalid Studio GLB header length.')
  const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(20, bin)))
  requireData(
    doc?.asset?.version === '2.0' &&
      Array.isArray(doc.scenes) &&
      Array.isArray(doc.nodes) &&
      doc.nodes.length <= 1024 &&
      Array.isArray(doc.meshes) &&
      doc.meshes.length <= 128 &&
      Array.isArray(doc.accessors) &&
      Array.isArray(doc.bufferViews) &&
      Array.isArray(doc.skins) &&
      (doc.images?.length ?? 0) <= 128 &&
      (doc.textures?.length ?? 0) <= 256,
    'Invalid Studio GLB layout. Choose a rigged Studio export.'
  )
  requireData(
    doc.buffers?.length === 1 &&
      !('uri' in doc.buffers[0]) &&
      (doc.images ?? []).every((image) => !('uri' in image) && validIndex(image.bufferView, doc.bufferViews.length)),
    'External resources are disabled. Choose a self-contained Studio GLB.'
  )
  requireData(
    [...(doc.extensionsUsed ?? []), ...(doc.extensionsRequired ?? [])].every((ext) => extensions.has(ext)),
    'Unsupported extension. Choose an original Studio GLB.'
  )
  for (const texture of doc.textures ?? []) {
    requireData(validIndex(texture.source, doc.images?.length), 'Invalid embedded texture reference.')
  }
  for (const material of doc.materials ?? []) {
    const pbr = material.pbrMetallicRoughness ?? {}
    for (const info of [pbr.baseColorTexture, pbr.metallicRoughnessTexture, material.normalTexture]) {
      if (!info) continue
      requireData(
        validIndex(info.index, doc.textures?.length) && (info.texCoord ?? 0) === 0,
        'Invalid texture coordinates or index.'
      )
      const uv = info.extensions?.KHR_texture_transform ?? {}
      for (const pair of [uv.scale, uv.offset]) {
        requireData(
          pair === undefined || (pair.length === 2 && pair.every(Number.isFinite)),
          'Invalid texture transform.'
        )
      }
      requireData(Number.isFinite(uv.rotation ?? 0) && Number.isFinite(info.scale ?? 1), 'Invalid texture transform.')
    }
    const tint = pbr.baseColorFactor ?? [1, 1, 1, 1]
    requireData(
      tint.length === 4 &&
        tint.every((x) => bounded(x, 1)) &&
        bounded(pbr.metallicFactor ?? 1, 1) &&
        bounded(pbr.roughnessFactor ?? 1, 1),
      'Invalid material parameters.'
    )
  }
  const extras = doc.scenes?.[doc.scene ?? 0]?.extras
  const settings = extras?.companionCloth
  const profile = extras?.companionClothSolver
  requireData(
    profile?.version === 1 &&
      settings?.version === 1 &&
      profile.solver === 'position-based' &&
      profile.stepHz === 60 &&
      Number.isFinite(profile.gravityY) &&
      Math.abs(profile.gravityY) <= 30 &&
      bounded(settings.breeze, 100) &&
      [...fabrics, 'Off'].includes(settings.fabric) &&
      Array.isArray(profile.panels) &&
      profile.panels.length > 0 &&
      profile.panels.length <= 3 &&
      new Set(profile.panels.map((p) => p.node)).size === profile.panels.length &&
      profile.panels.every((p) => garments.includes(p.node)) &&
      Array.isArray(profile.capsules) &&
      profile.capsules.length <= 32 &&
      profile.capsules.every((c) => typeof c.start === 'string' && typeof c.end === 'string' && bounded(c.radius, 0.5)),
    'Choose a Studio export with version 1 cloth constraints.'
  )
  for (const fabric of fabrics) {
    const f = profile.fabrics?.[fabric]
    requireData(
      f &&
        bounded(f.drag, 1) &&
        bounded(f.stretch, 1) &&
        bounded(f.bend, 1) &&
        bounded(f.pressure, 25) &&
        bounded(f.tether, 1)
    )
  }

  // Keep face targets intact. Remove just the superseded garment morphs
  // and their animation channels, including unused samplers on baked takes.
  const recorded = new Set()
  const pins = new Map()
  doc.nodes.forEach((node, index) => {
    if (node.mesh === undefined || !garments.includes(node.name)) return
    requireData(!pins.has(node.name))
    pins.set(node.name, node.extras?.scanPins ?? [])
    const mesh = doc.meshes[node.mesh]
    requireData(mesh.primitives?.length === 1 && Number.isInteger(node.skin))
    const primitive = mesh.primitives[0]
    const panel = profile.panels.find((piece) => piece.node === node.name)
    const count = doc.accessors[primitive.attributes.POSITION]?.count
    requireData(panel && validIndex(count - 1, 60000) && pins.get(node.name).every((i) => validIndex(i, count)))
    checkPanel(panel, count, node.name === 'Studio_Cape')
    if (!primitive.targets?.length) return
    const labels = mesh.extras?.targetNames
    requireData(labels?.length === primitive.targets.length && labels.every((label) => /^Cloth_\d+$/.test(label)))
    recorded.add(index)
    delete primitive.targets
    delete mesh.weights
    delete mesh.extras.targetNames
    delete node.weights
  })
  requireData(pins.size === profile.panels.length)
  for (const take of doc.animations ?? []) {
    take.channels = take.channels.filter(({ target }) => target.path !== 'weights' || !recorded.has(target.node))
    const used = [...new Set(take.channels.map((channel) => channel.sampler))]
    const remap = new Map(used.map((id, i) => [id, i]))
    take.samplers = used.map((id) => take.samplers[id])
    for (const channel of take.channels) channel.sampler = remap.get(channel.sampler)
  }
  delete extras.companionClothSolver
  delete doc.extensions?.VRMC_springBone
  for (const field of ['extensionsUsed', 'extensionsRequired']) {
    if (doc[field]) doc[field] = doc[field].filter((name) => name !== 'VRMC_springBone')
  }
  const binary = data.subarray(bin + 8)
  const access = makeReader(doc, binary)
  let totalPixels = 0
  for (let i = 0; i < (doc.images?.length ?? 0); i++) {
    const { width, height } = access.image(i)
    totalPixels += width * height
    requireData(
      width > 0 && height > 0 && width <= 8192 && height <= 8192 && totalPixels <= 64 * 1024 * 1024,
      'Embedded images exceed the Studio texture budget.'
    )
  }
  const nodeIndex = new Map()
  const nodes = doc.nodes
  requireData(nodes.length > 0 && nodes.length <= 1024 && doc.skins?.length <= 64)
  const parents = new Int32Array(nodes.length).fill(-1)
  for (const [i, node] of nodes.entries()) {
    if (node.name) nodeIndex.set(node.name, i)
    for (const child of node.children ?? []) {
      requireData(validIndex(child, nodes.length) && parents[child] === -1)
      parents[child] = i
    }
    for (const [field, size] of [
      ['translation', 3],
      ['rotation', 4],
      ['scale', 3],
      ['matrix', 16]
    ]) {
      const value = node[field]
      if (value !== undefined)
        requireData(value.length === size && value.every(finiteTransform), 'Invalid node transform.')
    }
  }
  const order = []
  for (let i = 0; i < parents.length; i++) if (parents[i] === -1) order.push(i)
  for (let i = 0; i < order.length; i++) order.push(...(nodes[order[i]].children ?? []))
  requireData(
    order.length === nodes.length && nodeIndex.has('Hips') && nodeIndex.has('Spine2'),
    'Invalid skeleton hierarchy.'
  )
  const skins = doc.skins.map(({ joints, inverseBindMatrices }) => {
    requireData(joints.length > 0 && joints.length <= 512 && joints.every((i) => validIndex(i, nodes.length)))
    const inverse = access.read(inverseBindMatrices, 'MAT4', joints.length)
    return { joints, inverse }
  })
  let budget = 500000
  const meshes = []
  const shapes = new Map()
  nodes.forEach((item, node) => {
    if (item.mesh === undefined) return
    const mesh = doc.meshes[item.mesh]
    requireData(mesh?.primitives.length === 1 && (item.skin === undefined || validIndex(item.skin, doc.skins.length)))
    const primitive = mesh.primitives[0]
    requireData(
      primitive.material === undefined || validIndex(primitive.material, doc.materials?.length),
      'Invalid Studio GLB material reference.'
    )
    const a = primitive.attributes
    const count = doc.accessors[a.POSITION].count
    budget -= count
    requireData((primitive.mode ?? 4) === 4 && budget >= 0 && validIndex(count - 1, 120000))
    const positions = access.read(a.POSITION, 'VEC3', count)
    const normals = access.read(a.NORMAL, 'VEC3', count)
    const uv = a.TEXCOORD_0 === undefined ? null : access.read(a.TEXCOORD_0, 'VEC2', count)
    // Workshop stores the groom dye and local skin shading in linear RGB.
    // Retain optional vertex alpha for translucent accessories too.
    let colors = null
    if (a.COLOR_0 !== undefined) {
      const type = doc.accessors[a.COLOR_0]?.type
      requireData(type === 'VEC3' || type === 'VEC4', 'Invalid vertex colors.')
      colors = access.read(a.COLOR_0, type, count)
    }
    // Rigid attachments such as earrings and hair roots inherit their
    // node transform. Use a one-joint palette for the renderer without
    // changing the source hierarchy or accepting incomplete skin data.
    let skin = item.skin
    const rigid = skin === undefined
    if (rigid) {
      requireData(a.JOINTS_0 === undefined && a.WEIGHTS_0 === undefined && skins.length < 64)
      skin = skins.length
      skins.push({ joints: [node], inverse: Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1) })
    }
    const joints = rigid ? new Float32Array(4 * count) : access.read(a.JOINTS_0, 'VEC4', count)
    const weights = rigid ? new Float32Array(4 * count) : access.read(a.WEIGHTS_0, 'VEC4', count)
    if (rigid) for (let i = 0; i < weights.length; i += 4) weights[i] = 1
    // Extruded accessories (e.g. star earrings) store three consecutive
    // vertices per face. Skinned garments still require explicit topology.
    const implicit = rigid && primitive.indices === undefined
    const elements = implicit ? count : doc.accessors[primitive.indices]?.count
    requireData(validIndex(elements - 1, 900000) && elements % 3 === 0)
    const indices = implicit
      ? Uint32Array.from({ length: count }, (_, i) => i)
      : access.read(primitive.indices, 'SCALAR', elements, true)
    requireData(
      indices.every((v) => v < count) &&
        weights.every((v) => bounded(v, 1)) &&
        joints.every((v) => validIndex(v, skins[skin].joints.length))
    )
    for (let i = 0; i < weights.length; i += 4) {
      const sum = weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3]
      requireData(Math.abs(sum - 1) < 0.01, 'Invalid skin weights.')
      for (let j = i; j < i + 4; j++) weights[j] /= sum
    }
    const targets = primitive.targets ?? []
    requireData(Array.isArray(targets) && targets.length <= 256, 'Invalid morph target count.')
    if (targets.length) {
      const rest = item.weights ?? mesh.weights ?? new Array(targets.length).fill(0)
      requireData(
        Array.isArray(rest) && rest.length === targets.length && rest.every(finiteTransform),
        'Invalid morph weights.'
      )
      const deltas = targets.map(({ POSITION, NORMAL }) => {
        requireData(POSITION !== undefined || NORMAL !== undefined, 'Unsupported Studio morph target.')
        return {
          positions: POSITION === undefined ? null : access.read(POSITION, 'VEC3', count),
          normals: NORMAL === undefined ? null : access.read(NORMAL, 'VEC3', count)
        }
      })
      shapes.set(node, { rest: new Float32Array(rest), deltas, positions, normals })
    }
    meshes.push({
      name: item.name,
      node,
      skin,
      material: primitive.material,
      indices,
      positions,
      normals,
      uv,
      colors,
      joints,
      weights
    })
  })
  requireData((doc.animations?.length ?? 0) <= 64)
  const clips = (doc.animations ?? []).map((clip, index) => {
    let duration = 0
    requireData(clip.channels.length <= 4096)
    const channels = clip.channels.map(({ sampler, target }) => {
      const { input, output, interpolation = 'LINEAR' } = clip.samplers[sampler]
      const morph = target.path === 'weights'
      const size = morph ? shapes.get(target.node)?.rest.length : target.path === 'rotation' ? 4 : 3
      const count = doc.accessors[input].count
      requireData(
        validIndex(target.node, nodes.length) &&
          size &&
          ['translation', 'rotation', 'scale', 'weights'].includes(target.path) &&
          validIndex(count - 1, 100000) &&
          (['LINEAR', 'STEP'].includes(interpolation) || (morph && interpolation === 'CUBICSPLINE'))
      )
      const times = access.read(input, 'SCALAR', count)
      requireData(
        times.every((v, i) => v >= 0 && (!i || v > times[i - 1])),
        'Invalid animation times.'
      )
      duration = Math.max(duration, times[count - 1])
      const values = morph
        ? access.read(output, 'SCALAR', count * size * (interpolation === 'CUBICSPLINE' ? 3 : 1))
        : access.read(output, size === 4 ? 'VEC4' : 'VEC3', count)
      return { node: target.node, path: target.path, times, values, interpolation }
    })
    return { name: clip.name || 'Action ' + (index + 1), duration, channels }
  })
  return {
    document: doc,
    meshes,
    skins,
    clips,
    shapes,
    profile,
    settings,
    pins,
    nodeIndex,
    parents,
    order,
    image: access.image
  }
}

// Read interleaved accessors and normalized integer normals/skin weights.
// Bound total decoded memory even if several accessor ranges overlap.
function makeReader(doc, binary) {
  const fields = {
    5120: [1, 'getInt8', 127],
    5121: [1, 'getUint8', 255],
    5122: [2, 'getInt16', 32767],
    5123: [2, 'getUint16', 65535],
    5125: [4, 'getUint32', 4294967295],
    5126: [4, 'getFloat32', 1]
  }
  const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength)
  let budget = 128 * 1024 * 1024
  function region(index) {
    const entry = doc.bufferViews[index]
    const start = entry?.byteOffset ?? 0
    requireData(
      entry?.buffer === 0 &&
        validIndex(start, binary.length) &&
        validIndex(entry.byteLength - 1, binary.length - start),
      'Invalid GLB buffer range.'
    )
    return { start, length: entry.byteLength, step: entry.byteStride }
  }
  function read(index, type, count, integer = false) {
    const accessor = doc.accessors[index]
    requireData(accessor?.type === type && accessor.count === count && Object.hasOwn(fields, accessor.componentType))
    const [bytes, getter, limit] = fields[accessor.componentType]
    const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type]
    const size = count * components
    budget -= size * 4
    requireData(budget >= 0 && Number.isSafeInteger(size) && size > 0, 'Invalid GLB attribute size.')
    if (integer) requireData([5121, 5123, 5125].includes(accessor.componentType) && !accessor.normalized)
    const values = integer ? new Uint32Array(size) : new Float32Array(size)
    function range(entry, n, width, packed) {
      const { start, length, step } = region(entry.bufferView)
      const offset = entry.byteOffset ?? 0
      const stride = step ?? width
      requireData(
        (!packed || step === undefined) &&
          Number.isInteger(stride) &&
          stride >= width &&
          validIndex(offset, length) &&
          offset + (n - 1) * stride + width <= length,
        'Invalid GLB attribute size.'
      )
      return { offset: start + offset, stride }
    }
    function readRow(from, row) {
      for (let j = 0; j < components; j++) {
        const v = view[getter](from + j * bytes, true)
        values[row * components + j] = accessor.normalized ? Math.max(-1, v / limit) : v
      }
    }
    if (accessor.bufferView !== undefined) {
      const { offset, stride } = range(accessor, count, components * bytes, false)
      for (let i = 0; i < count; i++) readRow(offset + i * stride, i)
    } else requireData((accessor.byteOffset ?? 0) === 0 && accessor.sparse, 'Missing GLB attribute.')
    // glTF sparse entries replace complete elements, either over an existing
    // buffer view or over implicit zeroes. Validate indices before writing.
    if (accessor.sparse) {
      const { indices, values: patch, count: n } = accessor.sparse
      requireData(
        validIndex(n - 1, count) && [5121, 5123, 5125].includes(indices.componentType),
        'Invalid sparse accessor.'
      )
      const [width, readIndex] = fields[indices.componentType]
      const source = range(indices, n, width, true)
      const data = range(patch, n, components * bytes, true)
      let previous = -1
      for (let i = 0; i < n; i++) {
        const index = view[readIndex](source.offset + i * width, true)
        requireData(index > previous && index < count, 'Invalid sparse index.')
        readRow(data.offset + i * data.stride, index)
        previous = index
      }
    }
    requireData(values.every(finiteTransform), 'Invalid or out-of-range Studio GLB attribute.')
    return values
  }
  function image(index) {
    const image = doc.images[index]
    requireData(['image/png', 'image/jpeg'].includes(image?.mimeType), 'Unsupported embedded image.')
    const { start, length } = region(image.bufferView)
    const bytes = binary.subarray(start, start + length)
    const [width, height] = imageDimensions(bytes, image.mimeType)
    return { bytes, mimeType: image.mimeType, width, height }
  }
  return { read, image }
}

// Check image dimensions before handing compressed bytes to a renderer.
function imageDimensions(bytes, type) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (type === 'image/png') {
    requireData(
      bytes.length >= 33 &&
        view.getUint32(0) === 0x89504e47 &&
        view.getUint32(4) === 0x0d0a1a0a &&
        view.getUint32(12) === 0x49484452,
      'Invalid embedded PNG image.'
    )
    return [view.getUint32(16), view.getUint32(20)]
  }
  requireData(bytes.length >= 4 && view.getUint16(0) === 0xffd8, 'Invalid embedded JPEG image.')
  let offset = 2
  while (offset + 4 <= bytes.length && bytes[offset] === 255) {
    while (bytes[offset] === 255) offset++
    const marker = bytes[offset++]
    if (marker === 0xda || marker === 0xd9) break
    const size = view.getUint16(offset)
    requireData(size >= 2 && offset + size <= bytes.length, 'Truncated JPEG image.')
    if ([0xc0, 0xc1, 0xc2].includes(marker) && size >= 8)
      return [view.getUint16(offset + 5), view.getUint16(offset + 3)]
    offset += size
  }
  throw new Error('Unsupported embedded JPEG image.')
}

// Column-major affine matrix multiplication. The translation is in column 3.
function multiply(a, ai, b, bi, out, oi) {
  for (let j = 0; j < 16; j += 4) {
    const x = b[bi + j],
      y = b[bi + j + 1],
      z = b[bi + j + 2],
      w = j === 12 ? 1 : 0
    for (let i = 0; i < 3; i++)
      out[oi + j + i] = a[ai + i] * x + a[ai + 4 + i] * y + a[ai + 8 + i] * z + a[ai + 12 + i] * w
    out[oi + j + 3] = w
  }
}

export function skinMatrices(skin, world, out = new Float32Array(skin.inverse.length)) {
  requireData(out.length === skin.inverse.length)
  for (let i = 0; i < skin.joints.length; i++) multiply(world, skin.joints[i] * 16, skin.inverse, i * 16, out, i * 16)
  return out
}

function compose(local, out) {
  if (local.matrix) {
    out.set(local.matrix)
    return
  }
  const [x, y, z, w] = local.rotation
  const [a, b, c] = local.scale
  const n = 2 / Math.max(x * x + y * y + z * z + w * w, 1e-12)
  out[0] = a * (1 - n * (y * y + z * z))
  out[1] = a * n * (x * y + w * z)
  out[2] = a * n * (x * z - w * y)
  out[3] = 0
  out[4] = b * n * (x * y - w * z)
  out[5] = b * (1 - n * (x * x + z * z))
  out[6] = b * n * (y * z + w * x)
  out[7] = 0
  out[8] = c * n * (x * z + w * y)
  out[9] = c * n * (y * z - w * x)
  out[10] = c * (1 - n * (x * x + y * y))
  out[11] = 0
  out.set(local.translation, 12)
  out[15] = 1
}

function evaluate(channel, seconds, dst) {
  const { values, times } = channel
  let low = 0,
    high = times.length
  while (high - low > 1) {
    const mid = (low + high) >> 1
    if (times[mid] <= seconds) low = mid
    else high = mid
  }
  const next = Math.min(high, times.length - 1)
  const t =
    low === next || channel.interpolation === 'STEP' ? 0 : clamp((seconds - times[low]) / (times[next] - times[low]))
  const size = dst.length,
    a = size * low,
    b = size * next
  if (channel.interpolation === 'CUBICSPLINE') {
    // glTF stores incoming tangent, value and outgoing tangent per key.
    const span = times[next] - times[low]
    const blend = t * t * (3 - 2 * t)
    for (let i = 0; i < size; i++) {
      dst[i] =
        (1 - blend) * values[3 * a + size + i] +
        blend * values[3 * b + size + i] +
        span * t * (1 - t) * ((1 - t) * values[3 * a + 2 * size + i] - t * values[3 * b + i])
    }
    return
  }
  let u = 1 - t,
    v = t
  if (channel.path === 'rotation') {
    let dot = 0
    for (let i = 0; i < 4; i++) dot += values[a + i] * values[b + i]
    const theta = Math.acos(clamp(Math.abs(dot)))
    if (theta > 1e-5) {
      u = Math.sin((1 - t) * theta) / Math.sin(theta)
      v = Math.sin(t * theta) / Math.sin(theta)
    }
    if (dot < 0) v = -v
  }
  for (let i = 0; i < size; i++) dst[i] = values[a + i] * u + values[b + i] * v
}

// Morph target deltas are relative to the unskinned base mesh. Keep one
// output per pose, independent of the shared model and the cloth panels.
function shapeState({ rest, deltas, positions, normals }) {
  const weights = rest.slice(),
    previous = rest.slice().fill(NaN)
  const output = { positions: positions.slice(), normals: normals.slice() }
  function add(dst, delta, weight) {
    if (!delta) return
    for (let i = 0; i < dst.length; i++) dst[i] += delta[i] * weight
  }
  function update() {
    if (previous.every((x, i) => x === weights[i])) return
    requireData(weights.every(finiteTransform), 'Invalid morph weights.')
    previous.set(weights)
    output.positions.set(positions)
    output.normals.set(normals)
    for (let j = 0; j < weights.length; j++) {
      const w = weights[j]
      if (!w) continue
      add(output.positions, deltas[j].positions, w)
      add(output.normals, deltas[j].normals, w)
    }
  }
  return { ...output, weights, rest, update }
}

// Optional sampler for hosts without their own skeletal animation system.
// sample() starts from rest every time, so partial clips never inherit old keys.
export function createPose(model) {
  const bind = model.document.nodes.map((node) => ({
    translation: node.translation ?? [0, 0, 0],
    rotation: node.rotation ?? [0, 0, 0, 1],
    scale: node.scale ?? [1, 1, 1],
    matrix: node.matrix
  }))
  const local = bind.map((node) => ({
    translation: new Float32Array(3),
    rotation: new Float32Array(4),
    scale: new Float32Array(3),
    matrix: node.matrix
  }))
  const morphs = new Map()
  for (const [node, shape] of model.shapes ?? []) {
    const state = shapeState(shape)
    morphs.set(node, state)
    local[node].weights = state.weights
  }
  const world = new Float32Array(bind.length * 16)
  const temp = new Float32Array(16)
  function updateWorld() {
    for (const shape of morphs.values()) shape.update()
    for (const i of model.order) {
      const parent = model.parents[i]
      compose(local[i], temp)
      if (parent === -1) world.set(temp, i * 16)
      else multiply(world, parent * 16, temp, 0, world, i * 16)
    }
    requireData(world.every(finiteTransform), 'Invalid animation transform. Choose a Studio skeleton in metres.')
    return world
  }
  function sample(clip = null, seconds = 0) {
    requireData(Number.isFinite(seconds), 'Animation time must be finite.')
    for (let i = 0; i < local.length; i++) {
      local[i].translation.set(bind[i].translation)
      local[i].rotation.set(bind[i].rotation)
      local[i].scale.set(bind[i].scale)
    }
    for (const shape of morphs.values()) shape.weights.set(shape.rest)
    for (const channel of clip?.channels ?? []) {
      requireData(
        validIndex(channel.node, local.length) && ['translation', 'rotation', 'scale', 'weights'].includes(channel.path)
      )
      const dst = local[channel.node][channel.path]
      requireData(
        dst &&
          channel.times.length &&
          (channel.interpolation !== 'CUBICSPLINE' || channel.path === 'weights') &&
          channel.times.length * dst.length * (channel.interpolation === 'CUBICSPLINE' ? 3 : 1) ===
            channel.values.length,
        'Invalid animation keys.'
      )
      evaluate(channel, seconds, dst)
    }
    return updateWorld()
  }
  sample()
  return { local, world, sample, updateWorld, morphs }
}

// Mutable scratch vectors avoid per-iteration allocations in the solver.
class Point {
  constructor(x = 0, y = 0, z = 0) {
    this.set(x, y, z)
  }
  set(x, y, z) {
    this.x = x
    this.y = y
    this.z = z
    return this
  }
  fromArray(values, i) {
    return this.set(values[i], values[i + 1], values[i + 2])
  }
  copy(p) {
    return this.set(p.x, p.y, p.z)
  }
  cross(a, b) {
    return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
  }
  dot(p) {
    return this.x * p.x + this.y * p.y + this.z * p.z
  }
  lengthSq() {
    return this.dot(this)
  }
  length() {
    return Math.sqrt(this.lengthSq())
  }
  distanceSq(p) {
    return (this.x - p.x) ** 2 + (this.y - p.y) ** 2 + (this.z - p.z) ** 2
  }
  distance(p) {
    return Math.sqrt(this.distanceSq(p))
  }
  normalize() {
    return this.mulScalar(1 / (this.length() || 1))
  }
  mulScalar(s) {
    return this.set(this.x * s, this.y * s, this.z * s)
  }
  add2(a, b) {
    return this.set(a.x + b.x, a.y + b.y, a.z + b.z)
  }
  sub2(a, b) {
    return this.set(a.x - b.x, a.y - b.y, a.z - b.z)
  }
  addScaled(p, s) {
    return this.set(this.x + s * p.x, this.y + s * p.y, this.z + s * p.z)
  }
  lerp(a, b, t) {
    return this.set(a.x + t * (b.x - a.x), a.y + t * (b.y - a.y), a.z + t * (b.z - a.z))
  }
}

// Thickness is the minimum separation of two layers in metres. The default
// applies to older exports which predate the optional v1 panel parameter.
export const layerDistance = (columns) => (columns ? 0.008 : 0.004)

// Build a depth-first bounding volume hierarchy over welded surface faces.
// Each internal node stores an escape index, allowing stackless traversal.
function faceTree(faces, source) {
  const vertices = Array.from({ length: faces.length / 3 }, (_, i) => i)
  const rest = new Float32Array(faces.length)
  for (let i = 0; i < faces.length; i += 3)
    for (let k = 0; k < 3; k++) {
      rest[i + k] = (source[3 * faces[i] + k] + source[3 * faces[i + 1] + k] + source[3 * faces[i + 2] + k]) / 3
    }
  const size = 2 * vertices.length - 1
  const escape = new Int32Array(size),
    index = new Int32Array(size).fill(-1)
  const bounds = new Float64Array(6 * size)
  let node = 0
  function build(ids) {
    const i = node++
    if (ids.length === 1) index[i] = ids[0]
    else {
      let longest = -1,
        axis = 0
      for (let j = 0; j < 3; j++) {
        let low = Infinity,
          high = -Infinity
        for (const id of ids) {
          const v = rest[3 * vertices[id] + j]
          if (v < low) low = v
          if (v > high) high = v
        }
        if (high - low > longest) {
          axis = j
          longest = high - low
        }
      }
      ids.sort((a, b) => rest[3 * vertices[a] + axis] - rest[3 * vertices[b] + axis])
      const split = ids.length >> 1
      build(ids.slice(0, split))
      build(ids.slice(split))
    }
    escape[i] = node
  }
  build(vertices.map((_, i) => i))
  function refit(paths) {
    for (let i = size - 1; i >= 0; i--) {
      const j = i * 6,
        id = index[i]
      if (id < 0) {
        const left = j + 6,
          right = 6 * escape[i + 1]
        for (let k = 0; k < 3; k++) {
          bounds[j + k] = Math.min(bounds[left + k], bounds[right + k])
          bounds[j + k + 3] = Math.max(bounds[left + k + 3], bounds[right + k + 3])
        }
      } else {
        const a = 6 * faces[3 * id],
          b = 6 * faces[3 * id + 1],
          c = 6 * faces[3 * id + 2]
        for (let k = 0; k < 3; k++) {
          bounds[j + k] = Math.min(paths[a + k], paths[b + k], paths[c + k])
          bounds[j + k + 3] = Math.max(paths[a + k + 3], paths[b + k + 3], paths[c + k + 3])
        }
      }
    }
  }
  return { refit, escape, index, bounds }
}

// Coordinates on the plane of the face and, for a near miss, its closest
// boundary edge. All scratch vectors live for the lifetime of the panel.
function triangleQuery() {
  const ab = new Point(),
    ac = new Point(),
    ap = new Point(),
    normal = new Point()
  const bary = new Point(),
    delta = new Point(),
    edge = new Point(),
    rel = new Point()
  function plane(p, a, b, c) {
    ab.sub2(b, a)
    ac.sub2(c, a)
    ap.sub2(p, a)
    normal.cross(ab, ac)
    return ap.dot(normal)
  }
  function interior() {
    const area2 = normal.lengthSq()
    const b = delta.cross(ap, ac).dot(normal) / area2
    const c = delta.cross(ab, ap).dot(normal) / area2
    bary.set(1 - b - c, b, c)
    return Math.min(bary.x, b, c) >= -1e-8
  }
  function segment(p, a, b, i) {
    edge.sub2(b, a)
    rel.sub2(p, a)
    const k = clamp(rel.dot(edge) / Math.max(edge.lengthSq(), 1e-20))
    rel.addScaled(edge, -k)
    if (rel.lengthSq() >= delta.lengthSq()) return
    delta.copy(rel)
    if (i === 0) bary.set(1 - k, k, 0)
    else if (i === 1) bary.set(0, 1 - k, k)
    else bary.set(k, 0, 1 - k)
  }
  function closestEdge(p, a, b, c) {
    delta.set(Infinity, 0, 0)
    segment(p, a, b, 0)
    segment(p, b, c, 1)
    segment(p, c, a, 2)
    return delta
  }
  return { plane, interior, closestEdge, normal, bary }
}

// A pair of moving segments can meet far from any vertex. Solve the
// parameters of the two closest interior points. Endpoints are handled by
// the vertex/triangle constraint. Parallel segments use their overlap midpoint.
function segmentQuery() {
  const u = new Point(),
    v = new Point(),
    r = new Point(),
    normal = new Point(),
    temp = new Point()
  const result = { s: 0, t: 0, normal, parallel: false, test }
  function test(p, a, b, c, epsilon) {
    u.sub2(p, a)
    v.sub2(c, b)
    r.sub2(b, a)
    normal.cross(u, v)
    const area = normal.lengthSq()
    result.parallel = area <= epsilon
    if (!result.parallel) {
      result.s = temp.cross(r, v).dot(normal) / area
      result.t = temp.cross(r, u).dot(normal) / area
      if (result.s <= 0 || result.s >= 1 || result.t <= 0 || result.t >= 1) return false
      normal.mulScalar(1 / Math.sqrt(area))
    } else {
      const length = u.lengthSq(),
        other = v.lengthSq()
      if (length < 1e-16 || other < 1e-16) return false
      const x = r.dot(u) / length,
        y = x + v.dot(u) / length
      const low = Math.max(0, Math.min(x, y)),
        high = Math.min(1, Math.max(x, y))
      if (low >= high) return false
      result.s = (low + high) / 2
      result.t = clamp((result.s * u.dot(v) - r.dot(v)) / other)
      normal.copy(r).mulScalar(-1).addScaled(u, result.s).addScaled(v, -result.t)
      normal.normalize()
    }
    return true
  }
  return result
}

// Coplanarity of four linearly moving points is cubic in time for both
// vertex/face and edge/edge pairs. Its four Bernstein coefficients can
// reject a pair immediately. Otherwise split at the derivative roots to
// find crossings even when both endpoints have the same signed volume.
function sweepQuery() {
  const u = new Point(),
    v = new Point(),
    w = new Point(),
    x = new Point(),
    y = new Point(),
    z = new Point()
  const normal = new Point(),
    middle = new Point(),
    scratch = new Point()
  const roots = new Float64Array(3)
  let first, last, linear, quad, cubic
  function value(t) {
    return ((cubic * t + quad) * t + linear) * t + first
  }
  function query(p, a, b, c, P, A, B, C) {
    u.sub2(p, a)
    v.sub2(b, a)
    w.sub2(c, a)
    x.sub2(P, A)
    y.sub2(B, A)
    z.sub2(C, A)
    normal.cross(v, w)
    first = u.dot(normal)
    middle.cross(v, z).addScaled(scratch.cross(y, w), 1)
    const b1 = x.dot(normal) + u.dot(middle)
    normal.cross(y, z)
    last = x.dot(normal)
    const b2 = u.dot(normal) + x.dot(middle)
    if ((first >= 0 && b1 >= 0 && b2 >= 0 && last >= 0) || (first <= 0 && b1 <= 0 && b2 <= 0 && last <= 0)) return 0
    linear = b1 - 3 * first
    quad = 3 * first - 2 * b1 + b2
    cubic = last - first + b1 - b2
    let count = 0
    const d = quad * quad - 3 * cubic * linear
    if (d > 0) {
      // Rationalize the root nearest zero to avoid cancellation.
      const s = -quad - (quad < 0 ? -1 : 1) * Math.sqrt(d)
      const h = linear / s,
        k = cubic === 0 ? Infinity : s / (3 * cubic)
      const t0 = Math.min(h, k),
        t1 = Math.max(h, k)
      if (t0 > 0 && t0 < 1) roots[count++] = t0
      if (t1 > 0 && t1 < 1) roots[count++] = t1
    }
    roots[count++] = 1
    let start = 0,
      old = first,
      hits = 0
    for (let j = 0; j < count; j++) {
      const end = roots[j],
        next = end === 1 ? last : value(end)
      if (old * next < 0) {
        let lo = start,
          hi = end
        for (let k = 0; k < 14; k++) {
          const mid = (lo + hi) / 2
          if (value(mid) * old > 0) lo = mid
          else hi = mid
        }
        // Time magnitude and the incoming side are stored together.
        roots[hits++] = (Math.sign(old) * (lo + hi)) / 2
      }
      start = end
      old = next
    }
    return hits
  }
  return { query, roots }
}

function newStats() {
  return {
    faces: 0,
    visits: 0,
    candidates: 0,
    contacts: 0,
    crossings: 0,
    edgeContacts: 0,
    betweenGarments: 0,
    limited: false
  }
}

// Associate each welded point and undirected edge with exactly one incident
// triangle. Overlapping swept triangle boxes can then enumerate the complete
// set of vertex/face and edge/edge pairs without a per-frame pair cache.
function surfaceTopology(surfaces) {
  const points = [],
    mass = [],
    faces = [],
    owners = [],
    group = [],
    spacing = [],
    rest = []
  const panels = [],
    adjacency = []
  let limited = false
  for (const { spec, indices, points: positions, rest: source, mass: weights = spec.inverseMass } of surfaces) {
    const distance = spec.selfCollisionDistance ?? layerDistance(spec.columns)
    const offset = points.length,
      g = panels.length
    const { vertices, particleByVertex: ids, stretchPairs } = spec
    const n = vertices.length,
      stride = Math.ceil(n / 32)
    requireData(n > 0 && n <= 8192 && positions.length === n && weights.length === n && bounded(distance, 0.02))
    const stats = newStats()
    panels.push({ offset, count: distance ? n : 0, stats })
    if (!distance) continue
    spacing[g] = distance
    const bits = new Uint32Array(n * stride)
    adjacency[g] = { bits, stride, offset }
    const link = (i, j) => {
      bits[i * stride + (j >> 5)] |= 1 << (j & 31)
      bits[j * stride + (i >> 5)] |= 1 << (i & 31)
    }
    for (let i = 0; i < n; i++) {
      const k = 3 * vertices[i]
      rest.push(source[k], source[k + 1], source[k + 2])
      points.push(positions[i])
      mass.push(weights[i])
      group.push(g)
      link(i, i)
    }
    for (let i = 0; i < stretchPairs.length; i += 2) link(stretchPairs[i], stretchPairs[i + 1])
    const seen = new Set(),
      edges = new Set(),
      claimed = new Uint8Array(n)
    const feature = (i, j) => {
      const pair = Math.min(i, j) * n + Math.max(i, j)
      const mask = (claimed[i] ? 0 : 1) | (edges.has(pair) ? 0 : 8)
      claimed[i] = 1
      edges.add(pair)
      return mask
    }
    for (let j = 0; j < indices.length; j += 3) {
      const a = ids[indices[j]],
        b = ids[indices[j + 1]],
        c = ids[indices[j + 2]]
      if (a === b || b === c || a === c) continue
      const lo = Math.min(a, b, c),
        hi = Math.max(a, b, c)
      const key = lo + n * (a + b + c - lo - hi + n * hi)
      if (seen.has(key)) continue
      seen.add(key)
      link(a, b)
      link(b, c)
      link(c, a)
      if (stats.faces >= 6 * n) {
        limited = true
        continue
      }
      faces.push(offset + a, offset + b, offset + c)
      owners.push(feature(a, b) | (feature(b, c) << 1) | (feature(c, a) << 2))
      stats.faces++
    }
    // Some welded cells lose all incident faces during decimation. Keep
    // their point contacts against other, non-degenerate faces.
    for (let i = 0; i < n; i++)
      if (!claimed[i]) {
        faces.push(offset + i, offset + i, offset + i)
        owners.push(1)
      }
  }
  return { points, mass, faces, owners, group, spacing, rest, panels, adjacency, limited }
}

export function createSelfCollision(spec, indices, points, rest, mass = spec.inverseMass) {
  return createSurfaceCollision([{ spec, indices, points, rest, mass }])
}

// Panels are integrated together so moving shirts, trouser legs and the
// free cape see one another at the same instant, including on slow frames.
export function createSurfaceCollision(surfaces) {
  requireData(surfaces.length <= 3)
  const { points, mass, faces, owners, group, spacing, rest, panels, adjacency, limited } = surfaceTopology(surfaces)
  const n = points.length
  if (!n || !mass.some((w) => w > 0) || !panels.some((p) => p.stats.faces)) return null
  const before = points.map(() => new Point())
  const touched = new Uint8Array(n)
  for (const panel of panels) panel.touched = touched.subarray(panel.offset, panel.offset + panel.count)
  const stats = newStats()
  stats.faces = panels.reduce((total, p) => total + p.stats.faces, 0)
  const { refit, escape, index, bounds } = faceTree(faces, rest)
  const pa = new Point(),
    pb = new Point(),
    pc = new Point(),
    pp = new Point()
  const drift = new Point(),
    normal = new Point(),
    delta = new Point()
  const prior = new Point(),
    path = new Point()
  const sweeps = sweepQuery(),
    triangle = triangleQuery(),
    segment = segmentQuery()
  const maxVisits = Math.min(380 * n, 930000),
    maxTests = Math.min(32 * n, 80000)
  // Solve vertex contacts first. Those corrections often clear an entire
  // folded lip, avoiding a second impulse from an edge at the same fold.
  const edgePairs = new Int32Array(maxTests * 4)
  let queued
  const particleBounds = new Float64Array(n * 6)
  const longest = Math.max(...spacing.filter(Boolean))
  let gap, threshold, limit, left, right, own
  function capture() {
    for (let i = 0; i < n; i++) before[i].copy(points[i])
  }
  function move(i, k) {
    if (!k) return
    const p = points[i]
    p.x += normal.x * k
    p.y += normal.y * k
    p.z += normal.z * k
    touched[i] = 1
  }
  function note(s, edge, crossing) {
    s.contacts++
    if (crossing) s.crossings++
    if (edge) s.edgeContacts++
    if (left !== right) s.betweenGarments++
  }
  // The Jacobian contains four signed barycentric weights. Points with
  // zero inverse mass still act as colliders without receiving impulses.
  function project(i, a, b, c, wi, wa, wb, wc, edge, crossing) {
    delta
      .set(0, 0, 0)
      .addScaled(points[i], wi)
      .addScaled(points[a], wa)
      .addScaled(points[b], wb)
      .addScaled(points[c], wc)
    const depth = gap - delta.dot(normal)
    if (depth <= 0) return false
    const pi = mass[i] * wi,
      pa = mass[a] * wa,
      pb = mass[b] * wb,
      pc = mass[c] * wc
    const divisor = pi * wi + pa * wa + pb * wb + pc * wc
    if (divisor < 1e-10) return false
    // Allow a swept impact to undo a larger approach than a resting-contact
    // solve. A grazing collision near a fixed corner must stay bounded.
    const step = Math.min(
      depth / divisor,
      (limit * (crossing ? 2 : 1)) / Math.max(Math.abs(pi), Math.abs(pa), Math.abs(pb), Math.abs(pc))
    )
    move(i, step * pi)
    move(a, step * pa)
    move(b, step * pb)
    move(c, step * pc)
    note(stats, edge, crossing)
    note(left, edge, crossing)
    if (right !== left) note(right, edge, crossing)
    return true
  }
  function test(i, a, b, c, edge) {
    if (!mass[i] && !mass[a] && !mass[b] && !mass[c]) return
    if (stats.candidates >= maxTests) {
      stats.limited = true
      return
    }
    stats.candidates++
    left.candidates++
    if (right !== left) right.candidates++
    const p = points[i],
      A = points[a],
      B = points[b],
      C = points[c]
    const roots = sweeps.query(before[i], before[a], before[b], before[c], p, A, B, C)
    for (let k = 0; k < roots; k++) {
      const root = sweeps.roots[k],
        t = Math.abs(root)
      pp.lerp(before[i], p, t)
      pa.lerp(before[a], A, t)
      pb.lerp(before[b], B, t)
      pc.lerp(before[c], C, t)
      if (edge) {
        if (!segment.test(pp, pa, pb, pc, threshold)) continue
        normal.copy(segment.normal).mulScalar(Math.sign(root))
        const { s, t: r } = segment
        if (project(i, a, b, c, s, 1 - s, r - 1, -r, true, true)) return
      } else {
        triangle.plane(pp, pa, pb, pc)
        if (triangle.normal.lengthSq() < threshold || !triangle.interior()) continue
        normal.copy(triangle.normal).normalize().mulScalar(Math.sign(root))
        const w = triangle.bary
        if (project(i, a, b, c, 1, -w.x, -w.y, -w.z, false, true)) return
      }
    }
    if (edge) {
      if (!segment.test(p, A, B, C, threshold)) return
      const { s, t } = segment
      if (segment.parallel) {
        // A parallel slide can be coplanar for the entire step. Check the
        // relative path of a pair in the overlap interval directly.
        prior
          .set(0, 0, 0)
          .addScaled(before[i], s)
          .addScaled(before[a], 1 - s)
          .addScaled(before[b], t - 1)
          .addScaled(before[c], -t)
        delta
          .set(0, 0, 0)
          .addScaled(p, s)
          .addScaled(A, 1 - s)
          .addScaled(B, t - 1)
          .addScaled(C, -t)
        path.sub2(delta, prior)
        const time = -prior.dot(path) / Math.max(path.lengthSq(), 1e-20)
        if (
          time > 0 &&
          time <= 1 &&
          prior.lengthSq() > 1e-18 &&
          path.mulScalar(time).addScaled(prior, 1).lengthSq() < gap * gap
        ) {
          normal.copy(prior).normalize()
          project(i, a, b, c, s, 1 - s, t - 1, -t, true, true)
        } else if (delta.lengthSq() < gap * gap && delta.lengthSq() > 1e-18) {
          normal.copy(delta).normalize()
          project(i, a, b, c, s, 1 - s, t - 1, -t, true, false)
        }
        return
      }
      normal.copy(segment.normal)
      delta.sub2(A, B)
      let side = delta.dot(normal)
      if (Math.abs(side) >= gap) return
      if (Math.abs(side) < 1e-10) side = delta.sub2(before[a], before[b]).dot(normal)
      if (side < 0) normal.mulScalar(-1)
      project(i, a, b, c, s, 1 - s, t - 1, -t, true, false)
    } else {
      const d = triangle.plane(p, A, B, C)
      const area2 = triangle.normal.lengthSq()
      if (area2 < threshold || d * d >= area2 * gap * gap) return
      if (triangle.interior()) {
        const side = d || delta.sub2(before[i], before[a]).dot(triangle.normal)
        normal.copy(triangle.normal).mulScalar((side < 0 ? -1 : 1) / Math.sqrt(area2))
      } else {
        const difference = triangle.closestEdge(p, A, B, C)
        if (difference.lengthSq() >= gap * gap || difference.lengthSq() < 1e-20) return
        normal.copy(difference).normalize()
      }
      const w = triangle.bary
      project(i, a, b, c, 1, -w.x, -w.y, -w.z, false, false)
    }
  }
  function vertex(i, a, b, c, box) {
    if (a === b) return
    if (own) {
      const { bits, stride, offset } = own
      const word = (i - offset) >> 5
      if (
        (bits[(a - offset) * stride + word] | bits[(b - offset) * stride + word] | bits[(c - offset) * stride + word]) &
        (1 << ((i - offset) & 31))
      )
        return
    }
    const k = i * 6,
      q = particleBounds
    if (
      q[k] > bounds[box + 3] + gap ||
      q[k + 3] < bounds[box] - gap ||
      q[k + 1] > bounds[box + 4] + gap ||
      q[k + 4] < bounds[box + 1] - gap ||
      q[k + 2] > bounds[box + 5] + gap ||
      q[k + 5] < bounds[box + 2] - gap
    )
      return
    test(i, a, b, c, false)
  }
  function edges(a, b, c, d) {
    if (own) {
      const { bits, stride, offset } = own
      const i = (a - offset) * stride,
        j = (b - offset) * stride,
        u = c - offset,
        v = d - offset
      if (
        (bits[i + (u >> 5)] | bits[j + (u >> 5)]) & (1 << (u & 31)) ||
        (bits[i + (v >> 5)] | bits[j + (v >> 5)]) & (1 << (v & 31))
      )
        return
    }
    const x = 6 * a,
      y = 6 * b,
      z = 6 * c,
      w = 6 * d,
      q = particleBounds
    for (let k = 0; k < 3; k++) {
      if (
        Math.min(q[x + k], q[y + k]) > Math.max(q[z + k + 3], q[w + k + 3]) + gap ||
        Math.min(q[z + k], q[w + k]) > Math.max(q[x + k + 3], q[y + k + 3]) + gap
      )
        return
    }
    if (queued === edgePairs.length) {
      stats.limited = true
      return
    }
    edgePairs[queued++] = b
    edgePairs[queued++] = a
    edgePairs[queued++] = c
    edgePairs[queued++] = d
  }
  function against(a, b, x, y, z, mask) {
    if (mask & 8) edges(a, b, x, y)
    if (mask & 16) edges(a, b, y, z)
    if (mask & 32) edges(a, b, z, x)
  }
  function clear(s) {
    s.visits = s.candidates = s.contacts = s.crossings = s.edgeContacts = s.betweenGarments = 0
    s.limited = limited
  }
  function solve(scale) {
    threshold = 1e-16 * scale ** 4
    limit = 0.08 * scale
    queued = 0
    clear(stats)
    for (const panel of panels) clear(panel.stats)
    touched.fill(0)
    // Removing common translation preserves the relative paths and keeps
    // swept bounds tight when a character runs across a scene.
    drift.set(0, 0, 0)
    for (let i = 0; i < n; i++) drift.addScaled(points[i], 1).addScaled(before[i], -1)
    drift.mulScalar(1 / n)
    for (let i = 0; i < n; i++) {
      const p = points[i],
        q = before[i].addScaled(drift, 1),
        k = i * 6
      particleBounds[k] = Math.min(p.x, q.x)
      particleBounds[k + 1] = Math.min(p.y, q.y)
      particleBounds[k + 2] = Math.min(p.z, q.z)
      particleBounds[k + 3] = Math.max(p.x, q.x)
      particleBounds[k + 4] = Math.max(p.y, q.y)
      particleBounds[k + 5] = Math.max(p.z, q.z)
    }
    refit(particleBounds)
    const maxGap = longest * scale
    scan: for (let l = 0; l < index.length; l++) {
      const f = index[l]
      if (f < 0) continue
      const i = 6 * l
      const x0 = bounds[i] - maxGap,
        y0 = bounds[i + 1] - maxGap,
        z0 = bounds[i + 2] - maxGap
      const x1 = bounds[i + 3] + maxGap,
        y1 = bounds[i + 4] + maxGap,
        z1 = bounds[i + 5] + maxGap
      const a = faces[f * 3],
        b = faces[f * 3 + 1],
        c = faces[f * 3 + 2]
      const g = group[a]
      left = panels[g].stats
      const firstVisit = stats.visits
      for (let r = l + 1; r < index.length; ) {
        if (++stats.visits > maxVisits || stats.candidates >= maxTests) {
          stats.limited = true
          break scan
        }
        const j = 6 * r
        if (
          bounds[j] > x1 ||
          bounds[j + 3] < x0 ||
          bounds[j + 1] > y1 ||
          bounds[j + 4] < y0 ||
          bounds[j + 2] > z1 ||
          bounds[j + 5] < z0
        ) {
          r = escape[r]
          continue
        }
        const h = index[r++]
        if (h < 0) continue
        const x = faces[h * 3],
          y = faces[h * 3 + 1],
          z = faces[h * 3 + 2]
        let m = owners[f],
          mask = owners[h]
        // Faces sharing one vertex can still meet along the two opposite
        // edges. All other features are direct neighbours of that vertex.
        // If two vertices are shared there is no eligible pair.
        if (a === x || a === y || a === z) {
          m &= 16
          mask &= a === x ? 16 : a === y ? 32 : 8
        }
        if (b === x || b === y || b === z) {
          m &= 32
          mask &= b === x ? 16 : b === y ? 32 : 8
        }
        if (c === x || c === y || c === z) {
          m &= 8
          mask &= c === x ? 16 : c === y ? 32 : 8
        }
        if (!(m | mask) || (!m && !(mask & 7)) || (!mask && !(m & 7))) continue
        const k = group[x]
        right = panels[k].stats
        own = g === k ? adjacency[g] : null
        gap = (scale * (spacing[g] + spacing[k])) / 2
        if (m & 1) vertex(a, x, y, z, j)
        if (m & 2) vertex(b, x, y, z, j)
        if (m & 4) vertex(c, x, y, z, j)
        if (mask & 1) vertex(x, a, b, c, i)
        if (mask & 2) vertex(y, a, b, c, i)
        if (mask & 4) vertex(z, a, b, c, i)
        if (m & 8) against(a, b, x, y, z, mask)
        if (m & 16) against(b, c, x, y, z, mask)
        if (m & 32) against(c, a, x, y, z, mask)
      }
      left.visits += stats.visits - firstVisit
    }
    for (let i = 0; i < queued; i += 4) {
      if (stats.candidates >= maxTests) {
        stats.limited = true
        break
      }
      const a = edgePairs[i],
        b = edgePairs[i + 1],
        c = edgePairs[i + 2],
        d = edgePairs[i + 3]
      const g = group[a],
        k = group[c]
      left = panels[g].stats
      right = panels[k].stats
      gap = (scale * (spacing[g] + spacing[k])) / 2
      test(a, b, c, d, true)
    }
    if (stats.limited) for (const panel of panels) panel.stats.limited = true
    return stats
  }
  return { capture, solve, touched, stats, panels }
}

function transform(m, p, out, w) {
  return out.set(
    m[0] * p.x + m[4] * p.y + m[8] * p.z + w * m[12],
    m[1] * p.x + m[5] * p.y + m[9] * p.z + w * m[13],
    m[2] * p.x + m[6] * p.y + m[10] * p.z + w * m[14]
  )
}

// Invert only the linear part. Near a singular joint blend, suppress the
// local offset rather than turning a small world-space motion into a spike.
function invertBasis(m, out) {
  const a = m[0],
    b = m[4],
    c = m[8],
    d = m[1],
    e = m[5],
    f = m[9],
    g = m[2],
    h = m[6],
    i = m[10]
  const det = a * (e * i - f * h) + b * (f * g - d * i) + c * (d * h - e * g)
  const scale = Math.abs(det) > 1e-10 ? 1 / det : 0
  out[0] = (e * i - f * h) * scale
  out[1] = (f * g - d * i) * scale
  out[2] = (d * h - e * g) * scale
  out[4] = (c * h - b * i) * scale
  out[5] = (a * i - c * g) * scale
  out[6] = (b * g - a * h) * scale
  out[8] = (b * f - c * e) * scale
  out[9] = (c * d - a * f) * scale
  out[10] = (a * e - b * d) * scale
}

// Two moving guide segments per lock, in head-local bind coordinates.
// Integrate endpoints in world space so a turn or sudden acceleration
// produces lag even with wind disabled. Rotations keep link lengths exact.
export function createHairMotion(paths) {
  requireData(paths.length > 0 && paths.length <= 56, 'Invalid hair guide count.')
  const rotations = new Float32Array(paths.length * 8)
  const point = (a) => new Point().fromArray(a, 0)
  const guides = paths.map(({ root, mid, tip, normal }) => {
    for (const a of [root, mid, tip, normal])
      requireData(a.length === 3 && a.every((v) => Number.isFinite(v) && Math.abs(v) <= 2), 'Invalid hair guide.')
    const base = point(root)
    const middle = point(mid).addScaled(base, 1)
    const end = point(tip).addScaled(middle, 1)
    const length = point(mid).length() + point(tip).length()
    const softness = smooth(length, 0.02, 0.19)
    const parts = [base, middle, end].map((local, i) => ({
      local,
      axis: i === 0 ? new Point() : point(i === 1 ? mid : tip).normalize(),
      length: i === 0 ? 0 : point(i === 1 ? mid : tip).length(),
      prev: new Point(),
      pos: new Point(),
      last: new Point(),
      goal: new Point(),
      anchor: new Point()
    }))
    requireData(parts[1].length > 1e-5 && parts[2].length > 1e-5 && length < 1, 'Invalid hair guide length.')
    return { parts, softness, normal: point(normal).normalize(), out: new Point() }
  })
  let fresh = true,
    elapsed = 0,
    remainder = 0
  const velocity = new Point(),
    axis = new Point(),
    bend = new Point(),
    out = new Point(),
    dir = new Point(),
    cross = new Point()
  function reset() {
    rotations.fill(0)
    for (let i = 3; i < rotations.length; i += 4) rotations[i] = 1
    elapsed = remainder = 0
    fresh = true
  }
  reset()
  function orient(index, j, bind, d, m) {
    // Inverse rigid head basis. Pose scale is removed during normalization.
    dir
      .set(
        m[0] * d.x + m[1] * d.y + m[2] * d.z,
        m[4] * d.x + m[5] * d.y + m[6] * d.z,
        m[8] * d.x + m[9] * d.y + m[10] * d.z
      )
      .normalize()
    cross.cross(bind, dir)
    const w = 1 + bind.dot(dir),
      h = 1 / Math.max(1e-12, Math.hypot(cross.x, cross.y, cross.z, w))
    const k = index * 8
    if (j === 1) {
      rotations[k] = cross.x * h
      rotations[k + 1] = cross.y * h
      rotations[k + 2] = cross.z * h
      rotations[k + 3] = w * h
      return
    }
    // Convert the second swing to its parent's frame.
    const a = rotations[k],
      b = rotations[k + 1],
      c = rotations[k + 2],
      d0 = rotations[k + 3]
    const { x, y, z } = cross
    rotations[k + 4] = (d0 * x - a * w - b * z + c * y) * h
    rotations[k + 5] = (d0 * y - b * w - c * x + a * z) * h
    rotations[k + 6] = (d0 * z - c * w - a * y + b * x) * h
    rotations[k + 7] = (d0 * w + a * x + b * y + c * z) * h
  }
  function update(seconds, head, breeze = 0) {
    if (!Number.isFinite(seconds) || seconds <= 0) return rotations
    remainder += Math.min(seconds, dt * 4)
    const steps = Math.floor(remainder / dt)
    if (!steps) return rotations
    remainder -= steps * dt
    const scale = Math.hypot(head[4], head[5], head[6])
    if (!(scale > 1e-7)) {
      reset()
      return rotations
    }
    const wind = clamp(breeze, 100) / 100
    for (let i = 0; i < guides.length; i++) {
      const { parts, softness, normal, out: surface } = guides[i]
      transform(head, normal, surface, 0).normalize()
      for (const p of parts) {
        p.last.copy(p.goal)
        transform(head, p.local, p.goal, 1)
      }
      if (fresh || parts[0].last.distanceSq(parts[0].goal) > (0.32 * scale) ** 2) {
        for (const p of parts) {
          p.pos.copy(p.goal)
          p.prev.copy(p.goal)
          p.last.copy(p.goal)
        }
      }
      for (let s = 1; s <= steps; s++) {
        for (const p of parts) p.anchor.lerp(p.last, p.goal, s / steps)
        parts[0].pos.copy(parts[0].anchor)
        const wave = (elapsed + dt * s) * 5.1 + parts[0].local.x * 23 + parts[0].local.y * 17
        for (let j = 1; j <= 2; j++) {
          const p = parts[j],
            parent = parts[j - 1]
          const length = p.length * scale
          velocity.sub2(p.pos, p.prev).mulScalar(0.74 + 0.13 * softness)
          p.prev.copy(p.pos)
          const accel = dt * dt * scale * (j === 1 ? 0.65 : 1)
          p.pos.addScaled(velocity, 1)
          p.pos.x += accel * wind * (5.8 + 2.3 * Math.sin(wave))
          p.pos.y += accel * (wind * 1.2 * Math.cos(wave) - 0.32 - 1.5 * softness)
          p.pos.z -= accel * wind * (2.1 + Math.sin(wave * 1.6))
          p.pos.lerp(p.pos, p.anchor, (j === 1 ? 0.43 : 0.32) * (1 - 0.66 * softness))
          // Restrict inward bending against a moving tangent plane sampled
          // at the root. Keep short fibres close to the original surface.
          axis.sub2(p.anchor, parent.anchor).normalize()
          bend.sub2(p.pos, parent.pos).mulScalar(1 / length)
          bend.addScaled(axis, -axis.dot(bend))
          out.copy(surface).addScaled(axis, -axis.dot(surface))
          const inward = bend.dot(out)
          if (inward < -0.012) bend.addScaled(out, (-0.012 - inward) / Math.max(1e-8, out.lengthSq()))
          const bound = (j === 1 ? 0.105 : 0.18) + softness * 0.31
          if (bend.lengthSq() > bound * bound) bend.normalize().mulScalar(bound)
          axis.addScaled(bend, 1).normalize()
          p.pos.copy(parent.pos).addScaled(axis, length)
          if (s === steps) orient(i, j, p.axis, axis, head)
        }
      }
    }
    fresh = false
    elapsed += dt * steps
    return rotations
  }
  return { update, reset, rotations }
}

function makePanel(model, spec) {
  const mesh = model.meshes.find((m) => m.name === spec.node)
  requireData(mesh && mesh.positions.length / 3 === spec.particleByVertex.length)
  const { positions: rest, normals: original, indices, joints, weights } = mesh
  const positions = rest.slice(),
    normals = original.slice()
  const skin = model.skins[mesh.skin]
  const palette = new Float32Array(skin.inverse.length)
  const count = rest.length / 3
  const cape = spec.node === 'Studio_Cape'
  const { particleByVertex: ids, columns, travel } = spec
  const inverseMass = spec.inverseMass.slice()
  for (const pin of model.pins.get(spec.node)) inverseMass[ids[pin]] = 0
  const particles = spec.vertices.map((v, i) => {
    const influence = []
    for (let j = v * 4; j < v * 4 + 4; j++) {
      if (weights[j] > 0)
        influence.push({ weight: weights[j], matrix: palette.subarray(16 * joints[j], 16 * joints[j] + 16) })
    }
    requireData(influence.length > 0)
    return {
      mass: inverseMass[i],
      influence,
      adjacent: [],
      bind: new Point().fromArray(rest, 3 * v),
      normal: cape ? new Point(0, 0, -1) : new Point().fromArray(original, 3 * v),
      pos: new Point(),
      prev: new Point(),
      goal: new Point(),
      last: new Point(),
      anchor: new Point(),
      out: new Point(),
      inverse: new Float32Array(16),
      offset: new Point(),
      filtered: new Point()
    }
  })
  const surface = { spec, indices, points: particles.map((p) => p.pos), rest, mass: inverseMass }
  const links = []
  for (const kind of ['stretch', 'bend']) {
    const pairs = spec[kind + 'Pairs']
    for (let i = 0; i < pairs.length; i += 2) {
      const a = particles[pairs[i]],
        b = particles[pairs[i + 1]]
      if (kind === 'stretch') {
        a.adjacent.push(b)
        b.adjacent.push(a)
      }
      const length = a.bind.distance(b.bind)
      if (length > 1e-4 && a.mass + b.mass > 0) links.push({ a, b, length, kind, weight: 1 / (a.mass + b.mass) })
    }
  }
  if (cape)
    particles.forEach((p, i) => {
      p.pin = particles[i % columns]
      p.length = p.bind.distance(p.pin.bind) * 1.025
      p.clearance = 0.013 - 0.04 * smooth(p.length, 0.22, 0.52) - 0.43 * smooth(p.length, 0.58, 0.84)
    })
  const capsules = cape
    ? model.profile.capsules.flatMap((c) => {
        const start = model.nodeIndex.get(c.start),
          end = model.nodeIndex.get(c.end)
        if (start === undefined || end === undefined) return []
        return [{ start: start * 16 + 12, end: end * 16 + 12, radius: c.radius, base: new Point(), axis: new Point() }]
      })
    : []
  const diff = new Point(),
    force = new Point(),
    blend = new Float64Array(16)
  let fresh = true
  function reset() {
    fresh = true
    positions.set(rest)
    normals.set(original)
  }
  function anchors(world) {
    skinMatrices(skin, world, palette)
    const scale = Math.hypot(palette[4], palette[5], palette[6])
    if (scale < 1e-6) return 0
    for (const c of capsules) {
      c.base.fromArray(world, c.start)
      diff.fromArray(world, c.end)
      c.axis.sub2(diff, c.base)
      c.inv = 1 / Math.max(c.axis.lengthSq(), 1e-8)
    }
    for (const p of particles) {
      blend.fill(0)
      for (const { weight, matrix } of p.influence) for (let i = 0; i < 16; i++) blend[i] += weight * matrix[i]
      p.last.copy(p.goal)
      transform(blend, p.bind, p.goal, 1)
      transform(blend, p.normal, p.out, 0).normalize()
      invertBasis(blend, p.inverse)
      if (fresh || p.last.distanceSq(p.goal) > (0.38 * scale) ** 2) {
        p.pos.copy(p.goal)
        p.prev.copy(p.goal)
        p.last.copy(p.goal)
      }
    }
    fresh = false
    return scale
  }
  function collide(p, scale) {
    const origin = cape ? p.pin.pos : p.anchor
    const max = scale * (cape ? p.length : travel * p.mass)
    diff.sub2(p.pos, origin)
    if (diff.lengthSq() > max * max) diff.normalize().mulScalar(max)
    if (!cape) diff.addScaled(p.out, -Math.min(0, diff.dot(p.out)))
    p.pos.add2(origin, diff)
    if (!cape) return
    for (const c of capsules) {
      diff.sub2(p.pos, c.base)
      diff.addScaled(c.axis, -clamp(diff.dot(c.axis) * c.inv))
      const d = diff.lengthSq(),
        radius = c.radius * scale
      if (d > 1e-10 && d < radius * radius) p.pos.addScaled(diff, radius / Math.sqrt(d) - 1)
    }
    if (p.length < 0.84) {
      const gap = diff.sub2(p.pos, p.anchor).dot(p.out)
      p.pos.addScaled(p.out, Math.max(0, p.clearance * scale - gap))
    }
  }

  function constrain(scale) {
    for (const p of particles) if (p.mass) collide(p, scale)
  }
  function predict(fraction, time, fabric, breeze, scale) {
    const gust = (fabric.pressure * breeze) / 100
    for (const p of particles) {
      p.anchor.lerp(p.last, p.goal, fraction)
      if (!p.mass) {
        p.pos.copy(p.anchor)
        continue
      }
      const phase = time * 3.6 + p.pos.y * 4 - p.pos.x * 2
      force.set(
        gust * (0.82 + 0.24 * Math.sin(phase) + 0.12 * Math.sin(phase * 2.43)),
        model.profile.gravityY + gust * 0.19 * Math.sin(phase),
        -gust * (0.42 + 0.21 * Math.cos(phase))
      )
      diff.sub2(p.pos, p.prev)
      p.prev.copy(p.pos)
      p.pos.addScaled(diff, fabric.drag).addScaled(force, dt * dt * scale * p.mass)
      if (!cape) p.pos.lerp(p.pos, p.anchor, fabric.tether)
    }
    for (let pass = 0; pass < spec.iterations; pass++) {
      for (const { a, b, length, weight, kind } of links) {
        const d = diff.sub2(b.pos, a.pos).length()
        if (d < 1e-7) continue
        const target = cape ? length * scale : 0.7 * a.anchor.distance(b.anchor) + 0.3 * length * scale
        const correction = (1 - target / d) * fabric[kind] * weight
        a.pos.addScaled(diff, a.mass * correction)
        b.pos.addScaled(diff, -b.mass * correction)
      }
      if (pass < spec.iterations - 1) constrain(scale)
    }
  }
  function write(touched) {
    // Transfer only the offset to bind space. The native render component
    // applies the actual skin transform once, preserving the original UVs.
    for (const p of particles) {
      transform(p.inverse, diff.sub2(p.pos, p.goal), p.offset, 0)
      if (p.offset.lengthSq() > travel * travel) p.offset.normalize().mulScalar(travel)
    }
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i]
      p.filtered.copy(p.offset)
      if (!cape && p.mass && p.adjacent.length && !touched?.[i]) {
        p.filtered.mulScalar(0.6)
        for (const q of p.adjacent) p.filtered.addScaled(q.offset, 0.4 / p.adjacent.length)
      }
    }
    for (let i = 0; i < count; i++) {
      const offset = particles[ids[i]].filtered
      positions[i * 3] = rest[i * 3] + offset.x
      positions[i * 3 + 1] = rest[i * 3 + 1] + offset.y
      positions[i * 3 + 2] = rest[i * 3 + 2] + offset.z
    }
    relight(positions, indices, normals, original)
  }
  return {
    surface,
    anchors,
    predict,
    constrain,
    write,
    reset,
    output: { node: mesh.node, name: mesh.name, positions, normals }
  }
}

// Simulated rotations replace just the guide joints in a private palette.
// The host keeps its original world array, including any baked tracks.
function hairPalette(model) {
  const doc = model.document,
    marker = doc.scenes[doc.scene ?? 0].extras?.companionHair
  if (marker === undefined) return
  const head = model.nodeIndex.get('Head')
  const mesh = model.meshes.find((m) => m.name === 'Studio_Strands')
  requireData(
    mesh &&
      head !== undefined &&
      marker?.version === 1 &&
      Number.isInteger(marker.guides) &&
      validIndex(marker.guides - 1, 56) &&
      Number.isInteger(marker.strands) &&
      marker.strands >= marker.guides &&
      marker.strands <= 4096 &&
      Array.isArray(marker.outward) &&
      marker.outward.length === marker.guides * 3,
    'Invalid Studio hair profile.'
  )
  const joints = new Set(model.skins[mesh.skin].joints)
  const chains = Array.from({ length: marker.guides }, (_, i) => {
    const slots = []
    for (let j = 0; j < 3; j++) {
      const id = model.nodeIndex.get('HairGuide_' + i + '_' + j)
      requireData(
        joints.has(id) &&
          model.parents[id] === (j ? slots[j - 1] : head) &&
          (doc.nodes[id].children?.length ?? 0) === (j === 2 ? 0 : 1),
        'Invalid Studio hair chain.'
      )
      slots.push(id)
    }
    return slots
  })
  const motion = createHairMotion(
    chains.map(([a, b, c], i) => ({
      root: doc.nodes[a].translation ?? [0, 0, 0],
      mid: doc.nodes[b].translation ?? [0, 0, 0],
      tip: doc.nodes[c].translation ?? [0, 0, 0],
      normal: marker.outward.slice(i * 3, i * 3 + 3)
    }))
  )
  const local = chains.flatMap((slots, i) =>
    slots.map((id, j) => ({
      id,
      translation: doc.nodes[id].translation ?? [0, 0, 0],
      rotation: j === 2 ? [0, 0, 0, 1] : motion.rotations.subarray(i * 8 + 4 * j, i * 8 + 4 * j + 4),
      scale: [1, 1, 1]
    }))
  )
  const result = new Float32Array(model.order.length * 16),
    matrix = new Float32Array(16)
  const headBasis = result.subarray(16 * head, 16 * head + 16)
  return {
    reset: motion.reset,
    update(seconds, world, breeze) {
      result.set(world)
      motion.update(seconds, headBasis, breeze)
      for (const joint of local) {
        compose(joint, matrix)
        multiply(result, 16 * model.parents[joint.id], matrix, 0, result, 16 * joint.id)
      }
      return result
    }
  }
}

// Generated from creator/src/strandChain.ts by scripts/portable-cloth/sync-strands.mjs
function strandChain(live, index, count, wisp, pinnedWeight, validTip) {
  const vertices = live.length / 3
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    vertices > 65535 ||
    vertices % 3 ||
    index.length > 6 * vertices ||
    index.length % 3
  )
    return
  const bind = live.slice()
  const rings = vertices / 3
  const edge = new Float32Array(3 * rings)
  const offset = new Float32Array(3 * rings)
  const velocity = new Float32Array(3 * rings)
  const length2 = new Float64Array(rings)
  const freedom = new Float32Array(rings)
  const fibres = []
  const centre = (k) => (bind[k] + bind[k + 3] + bind[k + 6]) / 3
  let start = 0
  for (let i = 0; i < index.length; i += 3) {
    const tip = index[i]
    if (index[i + 1] !== tip + 1 || index[i + 2] !== tip + 2) continue
    if (tip <= start || tip % 3 || tip + 2 >= vertices || !validTip(tip)) return
    let first = start + 3
    let length = 0
    for (let j = first; j <= tip; j += 3) {
      const k = j / 3
      const free = 1 - pinnedWeight(j)
      if (free === 0) {
        first = j + 3
        length = 0
      } else {
        for (let l = 0; l < 3; l++) edge[j + l] = centre(3 * j + l) - centre(3 * j + l - 9)
        length2[k] = edge[j] ** 2 + edge[j + 1] ** 2 + edge[j + 2] ** 2
        length += Math.sqrt(length2[k])
        freedom[k] = (free * (j - start)) / (tip - start)
      }
    }
    const phase = fibres.length * 2.39996 + (wisp ? 1.53 : 0)
    const rate = 24 + 11 * Math.sin(phase) ** 2 + 7 / (1 + 22 * length)
    const turn2 = Math.min(0.12, 35e-4 / Math.max(1e-6, length)) ** 2
    fibres.push({
      first,
      tip,
      x: centre(3 * tip),
      y: centre(3 * tip + 1),
      z: centre(3 * tip + 2),
      vx: 0,
      vy: 0,
      vz: 0,
      phase,
      rate,
      turn2
    })
    start = tip + 3
  }
  if (start !== vertices || fibres.length !== count) return
  const airLength = Math.hypot(0.35, 0.12, 1)
  const acrossLength = Math.hypot(1, 0.35)
  const previous = new Float64Array(16)
  const change = new Float64Array(16)
  let moved = false,
    fresh = true
  function restore() {
    if (!moved) return false
    live.set(bind)
    offset.fill(0)
    velocity.fill(0)
    for (const f of fibres) f.vx = f.vy = f.vz = 0
    moved = false
    return true
  }
  return (dt, time, wind, reset, motion, pose) => {
    const scale2 = pose[0] ** 2 + pose[1] ** 2 + pose[2] ** 2
    if (reset || fresh || !(dt > 0 && dt <= 0.2) || !(scale2 > 1e-12)) {
      previous.set(pose)
      fresh = !(scale2 > 1e-12)
      return restore()
    }
    if (dt < 1e-6) return false
    let settled = wind === 0
    for (let i = 0; i < 16; i++) {
      change[i] = previous[i] - pose[i]
      previous[i] = pose[i]
      if (change[i] !== 0) settled = false
    }
    if (settled && !moved) return false
    const scale = Math.sqrt(scale2)
    const air = (i) => (0.35 * pose[i] + 0.12 * pose[i + 1] - pose[i + 2]) / (scale * airLength)
    const across = (i) => (pose[i] + 0.35 * pose[i + 2]) / (scale * acrossLength)
    const ax = air(0),
      ay = air(4),
      az = air(8)
    const bx = across(0),
      by = across(4),
      bz = across(8)
    const steps = Math.ceil(dt * 60 - 1e-9) || 1
    const h = dt / steps
    for (const f of fibres) {
      const { first, tip, phase, rate, turn2, x: tx, y: ty, z: tz } = f
      const dx = change[0] * tx + change[4] * ty + change[8] * tz + change[12]
      const dy = change[1] * tx + change[5] * ty + change[9] * tz + change[13]
      const dz = change[2] * tx + change[6] * ty + change[10] * tz + change[14]
      const vx = (pose[0] * dx + pose[1] * dy + pose[2] * dz) / (dt * scale2)
      const vy = (pose[4] * dx + pose[5] * dy + pose[6] * dz) / (dt * scale2)
      const vz = (pose[8] * dx + pose[9] * dy + pose[10] * dz) / (dt * scale2)
      const impulse =
        0.13 * motion * Math.min(1, 1.5 / Math.sqrt((vx - f.vx) ** 2 + (vy - f.vy) ** 2 + (vz - f.vz) ** 2))
      const ix = (vx - f.vx) * impulse,
        iy = (vy - f.vy) * impulse,
        iz = (vz - f.vz) * impulse
      f.vx = vx
      f.vy = vy
      f.vz = vz
      const damping = 1 / (1 + 1.45 * rate * h)
      const spring = rate * rate * h
      for (let step = 0; step < steps; step++) {
        const t = time - (steps - 1 - step) * h
        const pressure = wind * h * (0.31 + 0.17 * Math.sin(phase + t * rate * 0.41))
        const eddy = wind * h * 0.19 * Math.cos(phase + t * rate * 0.54)
        const fx = pressure * ax + (step ? 0 : ix)
        const fy = pressure * ay + (step ? 0 : iy)
        const fz = pressure * az + (step ? 0 : iz)
        for (let j = first; j <= tip; j += 3) {
          const k = j / 3
          const ox = offset[j],
            oy = offset[j + 1],
            oz = offset[j + 2]
          const px = offset[j - 3],
            py = offset[j - 2],
            pz = offset[j - 1]
          const free = freedom[k]
          const side = eddy * free
          let x = ox - px + h * damping * (velocity[j] + free * (fx + side * bx) + spring * (0.45 * px - ox))
          let y = oy - py + h * damping * (velocity[j + 1] + free * (fy + side * by) + spring * (0.45 * py - oy))
          let z = oz - pz + h * damping * (velocity[j + 2] + free * (fz + side * bz) + spring * (0.45 * pz - oz))
          const d2 = x * x + y * y + z * z
          const limit = length2[k] * turn2
          if (d2 > limit) {
            const w = Math.sqrt(limit / d2)
            x *= w
            y *= w
            z *= w
          }
          const ex = edge[j],
            ey = edge[j + 1],
            ez = edge[j + 2]
          const norm = (ex + x) ** 2 + (ey + y) ** 2 + (ez + z) ** 2
          const scale3 = norm > 0 ? Math.sqrt(length2[k] / norm) : 1
          x = px + (ex + x) * scale3 - ex
          y = py + (ey + y) * scale3 - ey
          z = pz + (ez + z) * scale3 - ez
          velocity[j] = (x - ox) / h
          velocity[j + 1] = (y - oy) / h
          velocity[j + 2] = (z - oz) / h
          offset[j] = x
          offset[j + 1] = y
          offset[j + 2] = z
        }
      }
      for (let j = first; j <= tip; j += 3) {
        if (
          settled &&
          (offset[j] ** 2 + offset[j + 1] ** 2 + offset[j + 2] ** 2 > 1e-16 ||
            velocity[j] ** 2 + velocity[j + 1] ** 2 + velocity[j + 2] ** 2 > 1e-12)
        )
          settled = false
        for (let k = j * 3; k < j * 3 + 9; k += 3) {
          live[k] = bind[k] + offset[j]
          live[k + 1] = bind[k + 1] + offset[j + 1]
          live[k + 2] = bind[k + 2] + offset[j + 2]
        }
      }
    }
    moved = true
    if (settled) return restore()
    return true
  }
}
// End generated strand simulation

// Fine strands are streamed as pre-skin vertex positions. This is separate
// from the guide bones (authored clip tracks or host spring animation).
// Never modify the parsed GLB buffers shared by other instances.
function workshopStrands(model) {
  const doc = model.document
  const recipe = doc.scenes[doc.scene ?? 0].extras?.avatarWorkshop
  const layers = new Map()
  const drivers = []
  const head = model.nodeIndex.get('Head')
  if (recipe?.portrait && head !== undefined && recipe.hairMotion !== 0) {
    for (const name of ['HairFibres', 'HairWisps']) {
      const mesh = model.meshes.find((m) => m.name === name)
      if (!mesh) continue
      const count = doc.nodes[mesh.node].extras?.fibres
      const skin = model.skins[mesh.skin]
      if (!count || skin.joints[0] !== head) continue
      const output = { positions: mesh.positions.slice(), version: 0 }
      const solve = strandChain(
        output.positions,
        mesh.indices,
        count,
        name === 'HairWisps',
        (i) => mesh.weights[4 * i],
        (i) => doc.nodes[skin.joints[mesh.joints[4 * i + 2]]]?.name?.startsWith('HairGuide')
      )
      if (!solve) continue
      layers.set(mesh.node, output)
      drivers.push({ solve, output, pose: new Float64Array(16), skin })
    }
  }
  let time = 0
  const motion = Number.isFinite(recipe?.hairMotion) ? clamp(recipe.hairMotion / 100) : 0.65
  function reset() {
    time = 0
    for (const { solve, output, pose } of drivers) {
      pose.fill(0)
      if (solve(0, 0, 0, true, motion, pose)) output.version++
    }
  }
  function update(seconds, world, breeze) {
    if (seconds > 0.2) return reset()
    time += seconds
    for (const { solve, output, pose, skin } of drivers) {
      multiply(world, 16 * head, skin.inverse, 0, pose, 0)
      if (solve(seconds, time, (breeze / 5) * motion, false, motion, pose)) output.version++
    }
  }
  return { layers, reset, update }
}

// Per-instance state. Each output array keeps its identity so renderers can
// stream the same buffers for the lifetime of the avatar. Units are metres.
export function createCloth(model) {
  const hair = hairPalette(model)
  const strands = workshopStrands(model)
  let animatedWorld
  const pieces = model.profile.panels.map((spec) => makePanel(model, spec))
  const panels = pieces.map((piece) => piece.output)
  const contact = createSurfaceCollision(pieces.map((piece) => piece.surface))
  for (let i = 0; i < panels.length; i++) panels[i].collision = contact?.panels[i].stats
  const settings = { ...model.settings }
  let elapsed = 0,
    remainder = 0
  function reset() {
    elapsed = remainder = 0
    hair?.reset()
    strands.reset()
    animatedWorld = undefined
    for (const piece of pieces) piece.reset()
    return panels
  }
  function update(seconds, world) {
    if (!(seconds > 0) || !Number.isFinite(seconds)) return panels
    requireData(
      world?.length === model.order.length * 16 && world.every(finiteTransform),
      'Supply finite 4x4 node world matrices in original glTF node order.'
    )
    animatedWorld = hair?.update(seconds, world, settings.breeze)
    strands.update(seconds, world, settings.breeze)
    if (settings.fabric === 'Off') return panels
    remainder += Math.min(seconds, 4 * dt)
    const steps = Math.floor(remainder / dt)
    if (!steps) return panels
    remainder -= steps * dt
    const fabric = model.profile.fabrics[settings.fabric]
    let scale = 0
    for (const piece of pieces) {
      scale = piece.anchors(world)
      if (!scale) return panels
    }
    for (let i = 1; i <= steps; i++) {
      elapsed += dt
      contact?.capture()
      for (const piece of pieces) piece.predict(i / steps, elapsed, fabric, settings.breeze, scale)
      contact?.solve(scale)
      for (const piece of pieces) piece.constrain(scale)
    }
    for (let i = 0; i < pieces.length; i++) pieces[i].write(contact?.panels[i].touched)
    return panels
  }
  return {
    panels,
    strands: strands.layers,
    get animatedWorld() {
      return animatedWorld
    },
    reset,
    update,
    get settings() {
      return { ...settings }
    },
    setBreeze(value) {
      if (Number.isFinite(value)) settings.breeze = clamp(value, 100)
    },
    setFabric(value) {
      requireData([...fabrics, 'Off'].includes(value), 'Choose Cotton, Denim, Silk or Off.')
      settings.fabric = value
      reset()
    }
  }
}
