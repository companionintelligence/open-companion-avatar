import * as T from 'three'
import { describe, expect, it, vi } from 'vitest'
import { Kit } from '../dioramas/kit'
import { SCENES } from '../scenes'
import { bankHeight, bankNames, banks } from './banks'
import { hasJourney } from './episodes'

const journeys = SCENES.filter(hasJourney)

describe('Field edges', () => {
  it('assigns distinct landforms to all destinations', () => {
    expect(new Set(journeys.map(({ id }) => bankNames[id])).size).toBe(journeys.length)
  })

  it.each(journeys)('keeps $label walkable, with planted banks, bounded draws and disposable maps', ({ id }) => {
    const k = new Kit()
    banks(k, id)
    k.finish()
    const group = k.root.getObjectByName(bankNames[id])!
    const textures = new Set<T.Texture>()
    let draws = 0,
      triangles = 0
    group.traverse((node) => {
      if (!(node instanceof T.Mesh)) return
      draws++
      const g = node.geometry
      triangles +=
        ((g.index?.count ?? g.attributes.position.count) * (node instanceof T.InstancedMesh ? node.count : 1)) / 3
      for (const a of ['position', 'normal', 'uv', 'color']) {
        const attr = g.getAttribute(a)
        if (attr) expect(attr.array.every(Number.isFinite)).toBe(true)
      }
      for (const map of [node.material.map, node.material.bumpMap]) if (map) textures.add(map)
      if (node.name.endsWith('bank') || node.name === 'Watercourse') {
        const p = g.attributes.position
        let min = 100
        for (let i = 0; i < p.count; i++) min = Math.min(min, Math.abs(p.getX(i)))
        expect(min).toBeGreaterThan(15)
      }
    })
    expect(draws).toBeLessThanOrEqual(8)
    expect(triangles).toBeLessThan(35000)
    const reference = new Kit()
    expect(k.random()).toBe(reference.random())
    reference.dispose()
    const water = group.getObjectByName('Watercourse') as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial> | undefined
    expect(Boolean(water)).toBe(!['workshop', 'record-shop', 'datacenter-1970s', 'museum-1980s'].includes(id))
    if (water) {
      const ripples = water.material.bumpMap!
      for (const tick of k.ticks) tick(1, 0)
      expect(ripples.offset.y).toBeLessThan(0)
      // The steel frame also uses the kit’s box and cylinder materials.
      expect(textures.size).toBe((id === 'star-ferry' || id === 'star-deck') ? 4 : 2)
    }
    if ((id === 'star-ferry' || id === 'star-deck')) {
      expect(group.getObjectByName('Water lilies')).toBeTruthy()
      expect(group.getObjectByName('West bank')).toBeUndefined()
      // Neither side of the orbital pool may spill through its raised bed.
      const waterline = water!.geometry.attributes.position
      const rim = group.getObjectByName('East bank')!
      const ray = new T.Raycaster()
      const stride = (water!.geometry as T.PlaneGeometry).parameters.widthSegments + 1
      let clearance = Infinity
      for (let i = 0; i < waterline.count; i++) {
        if (i % stride !== 0 && (i + 1) % stride !== 0) continue
        ray.set(new T.Vector3(waterline.getX(i), 4, waterline.getZ(i)), new T.Vector3(0, -1, 0))
        clearance = Math.min(clearance, ray.intersectObject(rim)[0].point.y - waterline.getY(i))
      }
      expect(clearance).toBeGreaterThan(0)
    } else {
      for (const x of [-21.1, -16.23, 16.47, 21.22]) {
        const z = 3.5 * Math.sin(x) - 4
        const y = bankHeight(id, x, z)
        if (y === undefined) continue
        const ray = new T.Raycaster(new T.Vector3(x, 20, z), new T.Vector3(0, -1, 0))
        const ground = group.getObjectByName(x < 0 ? 'West bank' : 'East bank')!
        expect(ray.intersectObject(ground)[0].point.y).toBeCloseTo(y, 4)
      }
    }
    const dispose = vi.fn()
    for (const texture of textures) texture.addEventListener('dispose', dispose)
    k.dispose()
    expect(dispose).toHaveBeenCalledTimes(textures.size)
    expect(k.ticks).toHaveLength(0)
  })

  it('holds the water surface still when reduced motion is requested', () => {
    const k = new Kit()
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
    try {
      banks(k, 'kitchen')
      for (const tick of k.ticks) tick(10, 0)
      const water = k.root.getObjectByName('Watercourse') as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
      expect(water.material.bumpMap!.offset.toArray()).toEqual([0, 0])
    } finally {
      vi.unstubAllGlobals()
      k.dispose()
    }
  })
})
