import { BufferAttribute, BufferGeometry, Mesh, type Object3D } from 'three'

export type Detail = 'light' | 'full'
export function triangles(scene?: Object3D) {
  let n = 0
  scene?.traverse((child) => {
    if (child instanceof Mesh)
      n += (child.geometry.index?.count ?? child.geometry.attributes.position.count) / 3
  })
  return n
}

// Rebuild every attribute with the same mapping, including the four skin
// weights and all relative shape deltas. Dropping indices alone leaves the
// costly morph texture at its original dimensions.
export function compact(g: BufferGeometry, indices: Uint32Array, ribbonWidth = 1) {
  const map = new Int32Array(g.attributes.position.count).fill(-1)
  const vertices: number[] = []
  for (let i = 0; i < indices.length; i++) {
    const old = indices[i]
    if (old >= map.length) throw Error('Invalid portrait triangle.')
    if (map[old] === -1) map[old] = vertices.push(old) - 1
    indices[i] = map[old]
  }
  const chop = (a: BufferAttribute) => {
    if (!a.isBufferAttribute || a.count !== map.length) throw Error('Expected separate V4 vertex buffers.')
    const n = a.itemSize
    const dest = new BufferAttribute(a.array.slice(0, vertices.length * n), n, a.normalized)
    for (let i = 0; i < vertices.length; i++) {
      dest.copyAt(i, a, vertices[i])
      if (a === g.attributes.position && ribbonWidth !== 1) {
        const v = vertices[i] * 3
        const other = (vertices[i] ^ 1) * 3
        for (let k = 0; k < 3; k++)
          dest.array[i * 3 + k] += (a.array[v + k] - a.array[other + k]) * (ribbonWidth - 1) * 0.5
      }
    }
    return dest
  }
  const result = new BufferGeometry()
  for (const [key, attr] of Object.entries(g.attributes))
    result.setAttribute(key, chop(attr as BufferAttribute))
  for (const [key, attrs] of Object.entries(g.morphAttributes)) {
    if (attrs) Object.assign(result.morphAttributes, { [key]: attrs.map((a) => chop(a as BufferAttribute)) })
  }
  result.morphTargetsRelative = g.morphTargetsRelative
  result.setIndex(new BufferAttribute(vertices.length <= 65535 ? Uint16Array.from(indices) : indices, 1))
  result.computeBoundingSphere()
  return result
}

// V4 writes each ribbon as 32 left/right pairs. Keep complete roots, tips
// and both sides. Spread survivors over the whole head, never a front slice.
export function lightRibbons(g: BufferGeometry) {
  const count = g.attributes.position.count / 64
  if (!g.index || !Number.isInteger(count) || count < 1 || g.index.count !== count * 186)
    throw Error('Choose the V4 ribbon hair GLB or load the head alone.')
  const ids: number[] = []
  const step = Math.max(1, Math.ceil(count / 2100))
  for (let strand = 0; strand < count; strand += step) {
    let a = strand * 64
    for (let j = 1; j <= 10; j++) {
      const b = strand * 64 + 2 * Math.round((31 * j) / 10)
      ids.push(a, a + 1, b, b, a + 1, b + 1)
      a = b
    }
  }
  return compact(g, Uint32Array.from(ids), Math.min(3.4, step ** 0.7))
}

export async function reduceHead(scene: Object3D) {
  const { MeshoptSimplifier: simplify } = await import('meshoptimizer')
  await simplify.ready
  if (!simplify.supported) throw Error('This browser cannot simplify a portrait. Select Original.')
  scene.traverse((child) => {
    if (!(child instanceof Mesh)) return
    const g: BufferGeometry = child.geometry
    const p = g.attributes.position
    if (!g.index || g.index.count < 7200 || !(p.array instanceof Float32Array) || p.itemSize !== 3) return
    const face = child.name === 'skin'
    const desired = Math.floor((g.index.count * (face ? 0.36 : 0.24)) / 3) * 3
    const [indices] = simplify.simplify(
      Uint32Array.from(g.index.array),
      p.array,
      3,
      desired,
      face ? 0.004 : 0.012,
      ['LockBorder']
    )
    if (indices.length < 3 || indices.length >= g.index.count) return
    child.geometry = compact(g, indices)
    g.dispose()
  })
}
