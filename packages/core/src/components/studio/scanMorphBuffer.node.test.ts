import { it, expect } from 'vitest'
import { Mesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { compactFaceTargets } from './scanMorphBuffer'

function model(name: string) {
  const count = 90
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name, mesh: 0 }],
    meshes: [
      {
        primitives: [{ attributes: { POSITION: 1 }, targets: [{ POSITION: 0 }] }],
        extras: { targetNames: ['jawOpen'] }
      }
    ],
    accessors: [
      { bufferView: 0, type: 'VEC3', componentType: 5126, count, min: [0, -0.01, 0], max: [0, 0, 0] },
      { bufferView: 1, type: 'VEC3', componentType: 5126, count, min: [0, 0, 0], max: [count, 1, 0] }
    ],
    buffers: [{ byteLength: count * 24 }],
    bufferViews: [
      { buffer: 0, byteLength: count * 12, byteStride: 12, target: 34962 },
      { buffer: 0, byteLength: count * 12, byteOffset: count * 12, target: 34962 }
    ]
  }
  const data = new TextEncoder().encode(JSON.stringify(json))
  const size = (data.length + 3) & ~3
  const buffer = new ArrayBuffer(28 + size + count * 24)
  new Uint32Array(buffer, 0, 5).set([0x46546c67, 2, buffer.byteLength, size, 0x4e4f534a])
  new Uint8Array(buffer, 20, size).fill(32).set(data)
  new Uint32Array(buffer, 20 + size, 2).set([count * 24, 0x004e4942])
  const raw = new Float32Array(buffer, 28 + size)
  for (let i = 0; i < count; i++) {
    raw[(i + count) * 3] = i
    if (i % 30 === 0) raw[i * 3 + 1] = -0.01
  }
  return buffer
}

it('exports sparse face deltas without changing vertices, names or subsequent buffer views', async () => {
  const bytes = model('Wolf3D_Head')
  const result = compactFaceTargets(bytes)
  expect(result.byteLength).toBeLessThan(bytes.byteLength)
  const read = async (data: ArrayBuffer) => {
    const gltf = await new GLTFLoader().parseAsync(data, '')
    const mesh = gltf.scene.children[0] as Mesh
    return {
      points: mesh.geometry.attributes.position.array,
      delta: mesh.geometry.morphAttributes.position![0].array,
      names: mesh.morphTargetDictionary
    }
  }
  expect(await read(result)).toEqual(await read(bytes))
  expect(compactFaceTargets(result)).toBe(result)
  for (const name of ['Wolf3D_Teeth', 'Wolf3D_EyeLeft', 'Wolf3D_EyeRight']) {
    const input = model(name)
    expect(await read(compactFaceTargets(input))).toEqual(await read(input))
    expect(compactFaceTargets(input).byteLength).toBeLessThan(input.byteLength)
  }
  const other = model('Wolf3D_Outfit_Top')
  expect(compactFaceTargets(other)).toBe(other)
})
