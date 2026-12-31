// node scripts/portable-cloth/test-shapes.mjs <local-Studio-GLB>
// Exercise the binary parser without writing the model back to disk.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { readStudioGLB, createPose } from '../../packages/core/studio-assets/CompanionClothPortable.mjs'

function facialClip(bytes) {
  const jsonLength = bytes.readUInt32LE(12)
  const doc = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength))
  const parts = [bytes.subarray(28 + jsonLength)]
  let offset = parts[0].length
  function add(array) {
    const view = doc.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: array.byteLength }) - 1
    const padding = (4 - (array.byteLength % 4)) % 4
    parts.push(Buffer.from(array.buffer), Buffer.alloc(padding))
    offset += array.byteLength + padding
    return view
  }
  const times =
    doc.accessors.push({
      type: 'SCALAR',
      count: 2,
      componentType: 5126,
      bufferView: add(new Float32Array([0, 2])),
      min: [0],
      max: [2]
    }) - 1
  const clip = { name: 'Sparse face', channels: [], samplers: [] }
  const patches = []
  let indexOffset
  for (const [node, item] of doc.nodes.entries()) {
    if (!/Head|Teeth|EyeLeft|EyeRight/.test(item.name) || item.mesh === undefined) continue
    const primitive = doc.meshes[item.mesh].primitives[0]
    const count = primitive.targets?.length
    if (!count) continue
    const position = doc.accessors[primitive.attributes.POSITION]
    // First and last vertex move, all other rows are implicit zeros.
    const target =
      doc.accessors.push({
        type: 'VEC3',
        count: position.count,
        componentType: 5126,
        min: [0, 0, 0],
        max: [0.02, 0.01, 0],
        sparse: {
          count: 2,
          indices: { bufferView: add(new Uint32Array([0, position.count - 1])), componentType: 5125 },
          values: { bufferView: add(new Float32Array([0, 0.01, 0, 0.02, 0, 0])) }
        }
      }) - 1
    primitive.targets[0] = { POSITION: target }
    item.weights = new Array(count).fill(0)
    item.weights[0] = 0.125
    const indices = add(new Uint16Array([0, count]))
    indexOffset ??= doc.bufferViews[indices].byteOffset
    const output =
      doc.accessors.push({
        type: 'SCALAR',
        count: count * 2,
        componentType: 5126,
        ...(patches.length % 2 ? { bufferView: add(new Float32Array(count * 2)) } : {}),
        sparse: {
          count: 2,
          indices: { bufferView: indices, componentType: 5123 },
          values: { bufferView: add(new Float32Array([0.25, 0.75])) }
        }
      }) - 1
    const sampler = clip.samplers.push({ input: times, output, interpolation: 'LINEAR' }) - 1
    clip.channels.push({ sampler, target: { node, path: 'weights' } })
    patches.push(node)
  }
  assert(patches.length, 'Choose a Studio GLB with facial morphs')
  doc.animations = [clip]
  doc.buffers[0].byteLength = offset
  const json = Buffer.from(JSON.stringify(doc))
  const padding = (4 - (json.length % 4)) % 4
  const binary = Buffer.concat([
    bytes.subarray(0, 20),
    json,
    Buffer.alloc(padding, 32),
    bytes.subarray(20 + jsonLength, 28 + jsonLength),
    ...parts
  ])
  binary.writeUInt32LE(binary.length, 8)
  binary.writeUInt32LE(json.length + padding, 12)
  binary.writeUInt32LE(offset, 20 + json.length + padding)
  return { binary, patches, index: 28 + json.length + padding + indexOffset }
}
assert(process.argv.length > 2, 'Pass at least one Studio GLB with a face rig.')
for (const file of process.argv.slice(2)) {
  const { binary, patches, index } = facialClip(readFileSync(file))
  const model = readStudioGLB(binary)
  const pose = createPose(model)
  pose.sample(model.clips[0], 1)
  for (const node of patches) {
    const shape = model.shapes.get(node)
    const animated = pose.morphs.get(node)
    assert.equal(animated.weights[0], 0.5)
    assert.deepEqual(animated.positions.slice(3, -3), shape.positions.slice(3, -3))
    assert(Math.abs(animated.positions[1] - shape.positions[1] - 0.005) < 1e-6)
    assert(Math.abs(animated.positions.at(-3) - shape.positions.at(-3) - 0.01) < 1e-6)
  }
  pose.sample()
  for (const node of patches) assert.equal(pose.morphs.get(node).weights[0], 0.125)
  for (const badIndex of [0, 65535]) {
    binary.writeUInt16LE(badIndex, index + 2)
    assert.throws(() => readStudioGLB(binary), /sparse index/)
  }
  console.log(
    'Sparse facial positions and weights, reset and invalid index checks passed on',
    patches.map((node) => model.document.nodes[node].name)
  )
}
