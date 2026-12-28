import { BufferAttribute, type BufferGeometry } from 'three'

// Meshopt stores signed unit normals in normalized int16. Accumulating triangle
// areas directly into that buffer rounds tiny eyelid and garment faces to zero.
// Accumulate in float and retain the authored normals at degenerate vertices.
export function dynamicNormals(g: BufferGeometry) {
  const source = g.attributes.normal
  const values =
    source instanceof BufferAttribute && source.array instanceof Float32Array
      ? source.array
      : new Float32Array(source.count * 3)
  if (values !== source.array)
    for (let i = 0; i < source.count; i++) {
      values[i * 3] = source.getX(i)
      values[i * 3 + 1] = source.getY(i)
      values[i * 3 + 2] = source.getZ(i)
    }
  const rest = values.slice()
  if (values !== source.array) g.setAttribute('normal', new BufferAttribute(values, 3))
  return {
    update() {
      g.computeVertexNormals()
      for (let i = 0; i < values.length; i += 3) {
        if (values[i] === 0 && values[i + 1] === 0 && values[i + 2] === 0) {
          values[i] = rest[i]
          values[i + 1] = rest[i + 1]
          values[i + 2] = rest[i + 2]
        }
      }
    },
    restore() {
      values.set(rest)
      g.attributes.normal.needsUpdate = true
    }
  }
}
