import { InstancedMesh, Matrix4, MeshStandardMaterial, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { Kit } from '../dioramas/kit'
import type { JourneyId } from '../environmentTypes'
import { bankHeight } from './banks'
import { bedsFor, habitats } from './planting'
import { trees } from './trees'
import { woodland } from './woodland'

const ids = Object.keys(habitats) as JourneyId[]
describe.each(ids)('woodland in %s', (id) => {
  it('plants on dry banks, the far lip or blocked beds, away from the story specimen', () => {
    const sites = woodland(id)
    const [clue, ...beds] = bedsFor(id)
    expect(sites).toEqual(woodland(id))
    expect(sites.some((s) => s.shrub)).toBe(true)
    expect(sites.filter((s) => !s.shrub).length).toBeGreaterThanOrEqual(habitats[id].grove ? 28 : 3)
    for (const {
      at: [x, y, z]
    } of sites) {
      expect(Math.hypot(x - clue.x, z - clue.z)).toBeGreaterThan(clue.radius + 0.3)
      if (Math.abs(x) > 15) {
        const level = bankHeight(id, x, z)
        expect(level).toBeDefined()
        expect(y).toBeLessThanOrEqual(level!)
        expect(y).toBeGreaterThan(level! - 0.3)
      } else if (z < -18) {
        expect(Math.abs(x)).toBeGreaterThan(6)
        expect(z).toBeGreaterThan(-19.2)
      } else {
        expect(beds.some((b) => Math.hypot(b.x - x, b.z - z) < b.radius)).toBe(true)
      }
    }
  })
  it('batches the whole mixed stand and disposes of its bark', () => {
    const kit = new Kit()
    const sites = woodland(id)
    trees(kit, sites)
    const limbs = kit.root.getObjectByName('Tree limbs') as InstancedMesh
    const { shrubs, species, trees: count } = limbs.userData
    expect(shrubs + count).toBe(sites.length)
    expect(species.length).toBeGreaterThanOrEqual(habitats[id].grove ? 3 : 2)
    const material = limbs.material as MeshStandardMaterial
    let released = false
    material.bumpMap!.addEventListener('dispose', () => {
      released = true
    })
    expect(kit.root.children.length).toBeLessThanOrEqual(5)
    let triangles = 0
    for (const mesh of kit.root.children) {
      if (!(mesh instanceof InstancedMesh)) throw new Error('unbatched tree')
      expect(mesh.instanceMatrix.array.every(Number.isFinite)).toBe(true)
      triangles += (mesh.count * (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count)) / 3
    }
    expect(triangles).toBeLessThan(70000)
    kit.dispose()
    expect(released).toBe(true)
  })
})

it.each(['star-ferry', 'aurora-post', 'star-deck', 'northern-lights'] as const)(
  'keeps the %s nursery crowns inside the glass and below the grow lights',
  (id) => {
    const kit = new Kit()
    const sites = woodland(id)
    const beds = bedsFor(id).slice(1)
    trees(kit, sites)
    const matrix = new Matrix4()
    const vertex = new Vector3()
    let radius = 0,
      height = 0
    for (const mesh of kit.root.children) {
      if (!(mesh instanceof InstancedMesh)) throw new Error('unbatched tree')
      const pos = mesh.geometry.attributes.position
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix)
        const bed = beds.find((b) => Math.hypot(b.x - matrix.elements[12], b.z - matrix.elements[14]) < b.radius)!
        const site = sites.find((s) => s.at[0] === bed.x && s.at[2] === bed.z)!
        for (let j = 0; j < pos.count; j++) {
          vertex.fromBufferAttribute(pos, j).applyMatrix4(matrix)
          radius = Math.max(radius, Math.hypot(vertex.x - bed.x, vertex.z - bed.z) / bed.radius)
          height = Math.max(height, (vertex.y - site.at[1]) / bed.radius)
        }
      }
    }
    expect(radius).toBeLessThan(0.9)
    expect(height).toBeLessThan(1.39)
    kit.dispose()
  }
)
