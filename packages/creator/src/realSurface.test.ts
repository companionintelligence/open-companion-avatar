import {
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
} from 'three'
import { expect, it } from 'vitest'
import { refineHead } from './realSurface'

it('keeps oppositely wound UV copies of a split neck edge welded during skinning', () => {
  const g = new BufferGeometry()
  // The left triangle visits A then B. Its neighbor visits B then A at
  // the opposite edge of the atlas, with the joint slots also permuted.
  const a = [0, 1.58, 0],
    b = [0, 1.63, 0]
  g.setAttribute(
    'position',
    new Float32BufferAttribute([...a, ...b, -0.03, 1.6, 0, ...b, ...a, 0.03, 1.6, 0], 3),
  )
  g.setAttribute('uv', new Float32BufferAttribute([0, 0, 0, 1, 0.3, 0, 1, 1, 1, 0, 0.7, 1], 2))
  g.setAttribute(
    'skinIndex',
    new Uint16BufferAttribute(
      [1, 3, 5, 6, 2, 3, 4, 7, 0, 0, 0, 0, 7, 4, 3, 2, 6, 5, 3, 1, 0, 0, 0, 0],
      4,
    ),
  )
  g.setAttribute(
    'skinWeight',
    new Float32BufferAttribute(
      [
        0.5, 0.25, 0.125, 0.125, 0.5, 0.25, 0.125, 0.125, 1, 0, 0, 0, 0.125, 0.125, 0.25, 0.5,
        0.125, 0.125, 0.25, 0.5, 1, 0, 0, 0,
      ],
      4,
    ),
  )
  g.setIndex([0, 1, 2, 3, 4, 5])
  g.computeVertexNormals()
  g.morphAttributes.position = []
  const midpoint = refineHead(g, 1.7)
  const left = midpoint(0, 1)!,
    right = midpoint(3, 4)!
  const { uv, skinIndex, skinWeight } = g.attributes
  expect(uv.getX(left)).toBe(0)
  expect(uv.getX(right)).toBe(1)
  for (const i of [left, right]) {
    // Joint 3 contributes at both ends. Of the four joints tied for the
    // last slot, retain the lowest ID regardless of traversal order.
    const ids = Array.from({ length: 4 }, (_, k) => skinIndex.getComponent(i, k))
    expect(ids).toEqual([1, 2, 3, 4])
    const weights = ids.map((_, k) => skinWeight.getComponent(i, k))
    expect(weights.reduce((x, y) => x + y, 0)).toBeCloseTo(1, 6)
    weights.forEach((w, k) => expect(w).toBeCloseTo((k < 3 ? 4 : 1) / 13, 6))
  }
  const bones = Array.from({ length: 8 }, () => new Bone())
  const mesh = new SkinnedMesh(g)
  mesh.add(...bones)
  mesh.bind(new Skeleton(bones))
  bones[1].position.x = 0.07
  bones[2].rotation.z = -0.28
  bones[3].rotation.x = 0.34
  mesh.updateMatrixWorld(true)
  const p = mesh.getVertexPosition(left, new Vector3())
  expect(p.z).toBeGreaterThan(0.1)
  expect(p.distanceTo(mesh.getVertexPosition(right, new Vector3()))).toBeLessThan(1e-7)
})
