// Three's GLTFExporter writes a full VEC3 array for each morph. Only a
// small region moves when e.g. the left eyelid closes. Preserve the
// precise non-zero values using core glTF sparse accessors. No decoder
// extension, quantization or changes to animation channel numbers.
type View = { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }
type Accessor = {
  type: string
  componentType: number
  count: number
  bufferView?: number
  byteOffset?: number
  sparse?: { count: number; indices: { bufferView: number; componentType: number }; values: { bufferView: number } }
}
type Exported = {
  buffers: { byteLength: number }[]
  bufferViews: View[]
  accessors: Accessor[]
  meshes: { primitives: { targets?: { POSITION?: number }[] }[] }[]
  nodes: { name?: string; mesh?: number }[]
}

const aligned = (size: number) => Math.ceil(size / 4) * 4

// Called on the new, single-buffer binary produced by the exporter,
// never on the uploaded file. Keep every original view number in place
// so skin, texture, animation and extension references stay intact.
export function compactFaceTargets(binary: ArrayBuffer): ArrayBuffer {
  const header = new DataView(binary)
  const size = header.getUint32(12, true)
  const dataStart = size + 28
  const json: Exported = JSON.parse(new TextDecoder().decode(new Uint8Array(binary, 20, size)))
  if (json.buffers?.length !== 1 || !json.bufferViews || !json.accessors) return binary
  const candidates = new Set<number>()
  for (const node of json.nodes) {
    if (
      node.mesh === undefined ||
      !(
        node.name === 'Wolf3D_Head' ||
        node.name === 'Wolf3D_Teeth' ||
        node.name === 'Wolf3D_EyeLeft' ||
        node.name === 'Wolf3D_EyeRight'
      )
    )
      continue
    for (const p of json.meshes[node.mesh].primitives)
      for (const target of p.targets ?? []) if (target.POSITION !== undefined) candidates.add(target.POSITION)
  }
  if (!candidates.size) return binary
  const uses = new Uint32Array(json.bufferViews.length)
  for (const a of json.accessors) if (a.bufferView !== undefined) uses[a.bufferView]++
  const blocks = json.bufferViews.map((v) => new Uint8Array(binary, dataStart + (v.byteOffset ?? 0), v.byteLength))
  let saved = 0
  for (const key of candidates) {
    const a = json.accessors[key],
      id = a.bufferView
    if (
      id === undefined ||
      uses[id] !== 1 ||
      a.sparse ||
      a.byteOffset ||
      a.type !== 'VEC3' ||
      a.componentType !== 5126 ||
      a.count > 65536
    )
      continue
    const view = json.bufferViews[id]
    if ((view.byteStride ?? 12) !== 12 || view.byteLength !== a.count * 12) continue
    const src = new Float32Array(binary, blocks[id].byteOffset, a.count * 3)
    const ids: number[] = []
    for (let i = 0; i < a.count; i++) if (src[i * 3] || src[i * 3 + 1] || src[i * 3 + 2]) ids.push(i)
    // Use an explicit zero for an inactive control, e.g. a blink on
    // the lining. An empty sparse accessor is not legal glTF.
    if (!ids.length) ids.push(0)
    const gain = view.byteLength - aligned(ids.length * 2) - ids.length * 12
    if (gain < 256) continue
    const values = new Float32Array(ids.length * 3)
    for (let i = 0; i < ids.length; i++) values.set(src.subarray(3 * ids[i], 3 * ids[i] + 3), 3 * i)
    const indices = Uint16Array.from(ids)
    const indexView = blocks.length
    blocks[id] = new Uint8Array(values.buffer)
    blocks.push(new Uint8Array(indices.buffer))
    json.bufferViews[id] = { buffer: 0, byteLength: values.byteLength }
    json.bufferViews.push({ buffer: 0, byteLength: indices.byteLength })
    delete a.bufferView
    delete a.byteOffset
    a.sparse = {
      count: ids.length,
      indices: { bufferView: indexView, componentType: 5123 },
      values: { bufferView: id }
    }
    saved += gain
  }
  if (!saved) return binary
  let bytes = 0
  for (const view of json.bufferViews) {
    view.byteOffset = bytes
    bytes += aligned(view.byteLength)
  }
  json.buffers[0].byteLength = bytes
  const encoded = new TextEncoder().encode(JSON.stringify(json))
  const length = aligned(encoded.length)
  const result = new ArrayBuffer(length + 28 + bytes)
  if (result.byteLength >= binary.byteLength) return binary
  new Uint32Array(result, 0, 5).set([0x46546c67, 2, result.byteLength, length, 0x4e4f534a])
  new Uint8Array(result, 20, length).fill(32).set(encoded)
  new Uint32Array(result, length + 20, 2).set([bytes, 0x004e4942])
  const data = new Uint8Array(result, length + 28)
  for (const [i, block] of blocks.entries()) data.set(block, json.bufferViews[i].byteOffset)
  return result
}
