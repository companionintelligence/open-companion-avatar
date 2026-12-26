import { DataTexture, InstancedMesh, MeshLambertMaterial } from 'three'
import { expect, it } from 'vitest'
import { Kit } from '../dioramas/kit'
import { trees, type TreeSite } from './trees'

const species: TreeSite['kind'][] = ['apple', 'birch', 'willow', 'oak', 'pine']
const stand = Array.from(
  { length: 24 },
  (_, i): TreeSite => ({
    at: [i * 3, 1.2, -14],
    kind: species[i % species.length],
    height: 4 + (i % 5),
    color: '#789851',
    seed: i + 13
  })
)

it('batches a mixed stand and releases all three leaf textures on scene change', () => {
  const kit = new Kit()
  trees(kit, stand)
  const batches = kit.root.children.filter((m) => m instanceof InstancedMesh)
  expect(batches).toHaveLength(5)
  let triangles = 0
  const released: string[] = []
  for (const batch of batches) {
    expect(batch.instanceMatrix.array.every(Number.isFinite)).toBe(true)
    const g = batch.geometry
    triangles += (batch.count * (g.index?.count ?? g.attributes.position.count)) / 3
    const material = batch.material
    if (!(material instanceof MeshLambertMaterial) || !material.map) continue
    const mask = material.map as DataTexture
    expect(mask).toBeInstanceOf(DataTexture)
    expect(mask.generateMipmaps).toBe(true)
    const data = mask.image.data as Uint8Array
    expect(data.some((a, i) => i % 4 === 3 && a === 0)).toBe(true)
    expect(data.some((a, i) => i % 4 === 3 && a === 255)).toBe(true)
    mask.addEventListener('dispose', () => released.push(batch.name))
  }
  expect(triangles).toBeLessThan(100000)
  kit.dispose()
  expect(released.sort()).toEqual(['Foliage broadleaf', 'Foliage catkin', 'Foliage needle'])
  expect(kit.ticks).toHaveLength(0)
})

it('keeps neighbouring trees and scene random generation independent of planting order', () => {
  const sparse = new Kit()
  const dense = new Kit()
  trees(sparse, [])
  expect(sparse.root.children).toHaveLength(0)
  expect(sparse.ticks).toHaveLength(0)
  trees(sparse, [stand[0]])
  trees(dense, [stand[4], stand[0]])
  expect(sparse.random()).toEqual(dense.random())
  for (const mesh of sparse.root.children) {
    if (!(mesh instanceof InstancedMesh)) throw new Error('tree was not batched')
    const other = dense.root.getObjectByName(mesh.name) as InstancedMesh
    expect(other.instanceMatrix.array.slice(-mesh.count * 16)).toEqual(mesh.instanceMatrix.array)
  }
  sparse.dispose()
  dense.dispose()
})
