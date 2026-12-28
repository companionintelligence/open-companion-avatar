// Synthetic finger clips for browser and parser tests. No downloaded data.
// The index is straight for Point and folded for Fist. Flip the final
// quaternion's sign so interpolation also exercises hemisphere continuity.
export function handBank() {
  const digits = ['index', 'middle', 'ring', 'pinky', 'thumb']
  const chunks = [
    [0, 0.5, 2],
    [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, -1],
    [0, 0, 0, 1, 0, -0.5, 0, Math.sqrt(0.75), 0, 0, 0, -1],
    [0, 0, 0, 1, 0, 0.5, 0, Math.sqrt(0.75), 0, 0, 0, -1]
  ]
  const nodes = ['l', 'r'].flatMap((side, i) => {
    const start = i * 16
    const fingers = digits.flatMap((digit, k) =>
      [1, 2, 3].map((n) => ({
        name: digit + '_0' + n + '_' + side,
        translation: n === 1 ? [0.08, 0.03 - 0.02 * k, 0] : [0.03, 0, 0],
        children: n < 3 ? [start + k * 3 + n] : undefined
      }))
    )
    return [...fingers, { name: 'hand_' + side, children: digits.map((_, j) => start + j * 3) }]
  })
  function clip(name: string, start: number, count = 15) {
    const samplers = Array.from({ length: count }, (_, i) => ({
      input: 0,
      output: i < 3 && name.startsWith('Point') ? 1 : start === 0 ? 2 : 3,
      interpolation: 'LINEAR'
    }))
    const channels = samplers
      .map((_, sampler) => ({ sampler, target: { node: start + sampler, path: 'rotation' } }))
      .reverse()
    return { name, samplers, channels }
  }
  const bank = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [15, 31] }],
    buffers: [{ byteLength: chunks.flat().length * 4 }],
    accessors: chunks.map((_, bufferView) => ({
      bufferView,
      componentType: 5126,
      type: bufferView ? 'VEC4' : 'SCALAR',
      count: 3,
      ...(bufferView ? {} : { min: [0], max: [2] })
    })),
    bufferViews: chunks.map((chunk, i) => ({
      buffer: 0,
      byteOffset: 4 * chunks.slice(0, i).flat().length,
      byteLength: chunk.length * 4
    })),
    nodes,
    animations: [clip('Point_l', 0), clip('Point_l_wrist', 15, 1), clip('Point_r', 16), clip('Fist_r', 16)]
  }
  function encode() {
    const json = new TextEncoder().encode(JSON.stringify(bank))
    const size = Math.ceil(json.length / 4) * 4
    const data = new ArrayBuffer(28 + size + bank.buffers[0].byteLength)
    const words = new Uint32Array(data)
    words.set([0x46546c67, 2, data.byteLength, size, 0x4e4f534a])
    new Uint8Array(data, 20, size).fill(32).set(json)
    words.set([bank.buffers[0].byteLength, 0x004e4942], 5 + size / 4)
    new Float32Array(data, 28 + size).set(chunks.flat())
    return data
  }
  return { bank, chunks, encode, clip }
}

export function handFixture() {
  return new Uint8Array(handBank().encode())
}
