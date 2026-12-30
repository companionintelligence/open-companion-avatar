import { createRequire } from 'node:module'
import { join } from 'node:path'
import { GlbWriter, U8, I16, U16, F32 } from '../avatar-mesh.mjs'
import { writeGlb } from '../avatars/glb.mjs'
const { Quaternion, Vector3 } = createRequire(new URL('../../packages/core/package.json', import.meta.url))('three')

// A standard, single-buffer GLB for converters without Meshopt, texture WebP or
// quantized attribute support. Keep the morph target names and all four weights.
class Portable {
  parts = []
  length = 0
  bufferViews = []
  accessors = []
  view(bytes, target) {
    const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const padding = Buffer.alloc(-bytes.byteLength & 3)
    this.parts.push(data, padding)
    const view = { buffer: 0, byteOffset: this.length, byteLength: data.length, ...(target ? { target } : {}) }
    this.length += data.length + padding.length
    return this.bufferViews.push(view) - 1
  }
  addAttribute(values, type, componentType, { bounds, target = 34962 } = {}) {
    const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type]
    const data =
      componentType === F32
        ? Float32Array.from(values)
        : componentType === U8
          ? Uint8Array.from(values)
          : Uint16Array.from(values)
    const accessor = { type, componentType, count: data.length / size, bufferView: this.view(data, target) }
    if (bounds) {
      const min = Array(size).fill(Infinity),
        max = Array(size).fill(-Infinity)
      for (let i = 0; i < data.length; i++) {
        const k = i % size
        min[k] = Math.min(min[k], data[i])
        max[k] = Math.max(max[k], data[i])
      }
      Object.assign(accessor, { min, max })
    }
    return this.accessors.push(accessor) - 1
  }
  addTriangles(data) {
    return this.addAttribute(data, 'SCALAR', U16, { target: 34963 })
  }
  addImage({ name, mimeType, bytes }) {
    return { name, mimeType, bufferView: this.view(bytes) }
  }
  save(file, g) {
    g.buffers = [{ byteLength: this.length }]
    g.bufferViews = this.bufferViews
    g.accessors = this.accessors
    writeGlb(file, g, Buffer.concat(this.parts))
  }
}

function primitive(writer, p, mesh, portable) {
  const vector = (a, type, bounds = false) =>
    portable ? writer.addAttribute(a, type, F32, { bounds }) : writer.addFloats(a, type, 18, { bounds })
  const { position, normal, joints, weights, triangles, others, targets } = mesh
  p.indices = writer.addTriangles(triangles, position.length / 3)
  p.attributes = {
    POSITION: vector(position, 'VEC3', true),
    NORMAL: portable ? vector(normal, 'VEC3') : writer.addNormalized(normal, 'VEC3', I16),
    TEXCOORD_0: portable ? vector(others.TEXCOORD_0, 'VEC2') : writer.addNormalized(others.TEXCOORD_0, 'VEC2', U16),
    JOINTS_0: writer.addAttribute(joints, 'VEC4', U8),
    WEIGHTS_0: portable ? vector(weights, 'VEC4') : writer.addNormalized(weights, 'VEC4', U8)
  }
  if (targets.length)
    p.targets = targets.map((t) => ({
      POSITION: vector(t.position, 'VEC3', true),
      ...(t.normal ? { NORMAL: vector(t.normal, 'VEC3') } : {})
    }))
}

// June normally receives Companion's runtime gestures. Bake two short independent
// audition clips in the rig's own rest axes so other hosts can inspect movement.
function clips(writer, g) {
  const nod = g.nodes.findIndex((n) => n.name === 'Bip01 Head')
  const chest = g.nodes.findIndex((n) => n.name === 'Bip01 Spine2')
  const X = new Vector3(1, 0, 0),
    Z = new Vector3(0, 0, 1)
  function clip(name, seconds, tracks) {
    const channels = [],
      samplers = []
    const times = Array.from({ length: 33 }, (_, i) => i / 32)
    const input = writer.addAttribute(
      times.map((t) => t * seconds),
      'SCALAR',
      F32,
      { bounds: true, target: 0 }
    )
    for (const [node, axis, rotation] of tracks) {
      const rest = new Quaternion(...g.nodes[node].rotation)
      const keys = times.flatMap((t) =>
        rest
          .clone()
          .multiply(new Quaternion().setFromAxisAngle(axis, rotation(t)))
          .toArray()
      )
      const output = writer.addAttribute(keys, 'VEC4', F32, { target: 0 })
      channels.push({ sampler: samplers.length, target: { path: 'rotation', node } })
      samplers.push({ input, output, interpolation: 'LINEAR' })
    }
    return { name, channels, samplers }
  }
  return [
    clip('Listen', 4, [
      [chest, Z, (t) => 0.013 * (1 - Math.cos(2 * Math.PI * t))],
      [nod, X, (t) => 0.065 * Math.sin(2 * Math.PI * t)]
    ]),
    clip('Nod', 1.3, [[nod, Z, (t) => 0.16 * Math.sin(Math.PI * t) ** 4]])
  ]
}

export function writeProfile(folder, source, meshes, binds, images, { portable, filename }) {
  const g = structuredClone(source.json)
  g.asset.generator = 'Companion Avatar Studio • turntable'
  const writer = portable ? new Portable() : new GlbWriter()
  if (portable) {
    g.textures = g.textures.map((texture) => ({
      sampler: texture.sampler,
      source: texture.source ?? texture.extensions.EXT_texture_webp.source
    }))
    g.extensionsUsed = ['KHR_materials_specular']
    delete g.extensionsRequired
  }
  let triangles = 0
  for (const [i, m] of g.meshes.entries())
    for (const [j, p] of m.primitives.entries()) {
      const mesh = meshes[i][j]
      primitive(writer, p, mesh, portable)
      triangles += mesh.triangles.length / 3
    }
  g.skins.forEach((skin, i) => {
    skin.inverseBindMatrices = writer.addAttribute(binds[i], 'MAT4', F32, { target: 0 })
  })
  g.images = images.map((im) => writer.addImage(im))
  g.animations = clips(writer, g)
  writer.save(join(folder, filename), g)
  return {
    triangles,
    clips: g.animations.map((a) => a.name),
    channels: g.meshes[0].extras.targetNames.length,
    joints: g.skins[0].joints.length
  }
}
