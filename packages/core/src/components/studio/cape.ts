import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  MeshStandardMaterial,
  SkinnedMesh,
  Uint16BufferAttribute
} from 'three'
import { frameOf, type Design } from './design'

export const rowSize = 17

// A pleated panel tailored to the two shoulder heights. Bind it as an ordinary garment
// so that the same model still dresses correctly in GLB viewers without our solver.
export function addCape(body: SkinnedMesh, design: Design) {
  const vertices: number[] = [],
    uv: number[] = [],
    indices: number[] = [],
    bones: number[] = [],
    weights: number[] = []
  const columns = rowSize - 1,
    rows = 24
  const top = frameOf(design.face).eyes - 0.179
  const joint = (name: string) => body.skeleton.bones.findIndex((b) => b.name === name)
  const chest = joint('Spine2'),
    hip = joint('Hips')
  for (let row = 0; row <= rows; row++)
    for (let col = 0; col <= columns; col++) {
      const t = row / rows,
        u = col / columns,
        side = 2 * u - 1
      const x = side * (0.159 + t * 0.156)
      const y = top - 0.965 * t - 0.032 * side ** 2
      const z = -0.151 - 0.086 * t + 0.038 * side ** 2 * (1 - t) + (0.005 + 0.012 * t) * Math.cos(12 * Math.PI * u)
      vertices.push(x, y, z)
      uv.push(u, t)
      const blend = Math.min(1, t * 2.5)
      bones.push(chest, hip, 0, 0)
      weights.push(1 - blend, blend, 0, 0)
      const i = row * (columns + 1) + col
      if (row && col) {
        const prev = i - columns - 1
        indices.push(prev - 1, prev, i, i, i - 1, prev - 1)
      }
    }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  g.setAttribute('skinIndex', new Uint16BufferAttribute(bones, 4))
  g.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
  g.setIndex(indices)
  g.computeVertexNormals()
  const cape = new SkinnedMesh(g, new MeshStandardMaterial({ side: DoubleSide, roughness: 0.78 }))
  cape.name = 'Studio_Cape'
  body.parent!.add(cape)
  cape.bind(body.skeleton, body.bindMatrix)
}
