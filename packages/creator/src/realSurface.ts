import { BufferAttribute, Vector3, type BufferGeometry } from 'three'
import { bakeSkinVisibility } from './realSkinVisibility'

// Curved edge interpolation on the head. Split both triangles sharing an edge,
// including the transition to the unsplit neck. Copy every morph to the new
// vertices, so lips and eyelids retain their attachment through the full clip.
export function refineHead(g: BufferGeometry, eyeY: number) {
  bakeSkinVisibility(g, eyeY)
  const { position, normal } = g.attributes
  const n = position.count
  const pairs: number[] = [],
    faces: number[] = []
  const edges = new Map<number, number>()
  const index = g.index!.array
  const a = new Vector3(),
    b = new Vector3(),
    ab = new Vector3(),
    na = new Vector3(),
    nb = new Vector3()
  const offsets: number[] = []
  function mid(i: number, j: number) {
    if (position.getY(i) < eyeY - 0.129 || position.getY(j) < eyeY - 0.129) return -1
    const key = Math.min(i, j) * n + Math.max(i, j)
    const found = edges.get(key)
    if (found !== undefined) return found
    a.fromBufferAttribute(position, i)
    b.fromBufferAttribute(position, j)
    ab.subVectors(b, a)
    if (ab.lengthSq() < 0.00000225) return -1
    na.fromBufferAttribute(normal, i)
    nb.fromBufferAttribute(normal, j)
    const result = n + pairs.length / 2
    edges.set(key, result)
    pairs.push(i, j)
    const f = na.dot(nb) < 0.28 ? 0 : 0.119
    const da = -f * ab.dot(na),
      db = f * ab.dot(nb)
    na.multiplyScalar(da).addScaledVector(nb, db)
    offsets.push(na.x, na.y, na.z)
    return result
  }
  function split(i: number, j: number, k: number, ij: number, jk: number, ki: number) {
    if (ij < 0 && jk < 0 && ki < 0) faces.push(i, j, k)
    else if (ij >= 0 && jk >= 0 && ki >= 0) faces.push(i, ij, ki, ij, j, jk, ki, jk, k, ij, jk, ki)
    else if (ij >= 0 && ki < 0) {
      faces.push(i, ij, k)
      if (jk < 0) faces.push(ij, j, k)
      else faces.push(ij, j, jk, ij, jk, k)
    } else split(j, k, i, jk, ki, ij)
  }
  for (let t = 0; t < index.length; t += 3) {
    const i = index[t],
      j = index[t + 1],
      k = index[t + 2]
    split(i, j, k, mid(i, j), mid(j, k), mid(k, i))
  }
  function fill(attr: BufferAttribute, mode: string) {
    const size = attr.itemSize
    const out = new BufferAttribute(
      new (attr.array.constructor as Float32ArrayConstructor)((n + pairs.length / 2) * size),
      size,
      attr.normalized,
    )
    out.name = attr.name
    out.array.set(attr.array)
    if (mode === 'skinIndex' || mode === 'skinWeight') return out
    for (let k = 0; k < pairs.length; k += 2) {
      const x = pairs[k] * size,
        y = pairs[k + 1] * size,
        start = (n + k / 2) * size
      for (let c = 0; c < size; c++) {
        out.array[start + c] =
          (attr.array[x + c] + attr.array[y + c]) * 0.5 +
          (mode === 'position' ? offsets[(k / 2) * 3 + c] : 0)
      }
    }
    return out
  }
  for (const [key, attr] of Object.entries(g.attributes))
    g.setAttribute(key, fill(attr as BufferAttribute, key))
  const { skinIndex, skinWeight } = g.attributes
  if (skinIndex && skinWeight) {
    // Blend influences by joint, since the slot order can differ between
    // endpoints. Resolve ties by ID so both copies of a UV cut deform alike.
    const sums = new Map<number, number>()
    for (let k = 0; k < pairs.length; k += 2) {
      sums.clear()
      for (let e = k; e <= k + 1; e++) {
        for (let slot = 0; slot < 4; slot++) {
          const w = skinWeight.getComponent(pairs[e], slot)
          if (!w) continue
          const id = skinIndex.getComponent(pairs[e], slot)
          sums.set(id, (sums.get(id) ?? 0) + 0.5 * w)
        }
      }
      const top = Array.from(sums)
        .sort(([a, x], [b, y]) => y - x || a - b)
        .slice(0, 4)
      const total = top.reduce((s, [, w]) => s + w, 0)
      if (!(total > 0)) throw Error('Missing skin weights on head edge.')
      for (const [slot, [id, w]] of top.entries()) {
        skinIndex.setComponent(n + k / 2, slot, id)
        skinWeight.setComponent(n + k / 2, slot, w / total)
      }
    }
  }
  g.morphAttributes.position = g.morphAttributes.position!.map((attr) =>
    fill(attr as BufferAttribute, 'morph'),
  )
  g.setIndex(faces)
  g.normalizeNormals()
  return (i: number, j: number) => edges.get(Math.min(i, j) * n + Math.max(i, j))
}
