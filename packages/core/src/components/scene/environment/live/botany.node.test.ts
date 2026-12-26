import * as T from 'three'
import { describe, expect, it, vi } from 'vitest'
import { Kit } from '../dioramas/kit'
import { plantBed, type Specimen } from './botany'

const species: Specimen[] = [
  'palm',
  'pothos',
  'nasturtium',
  'flax',
  'thrift',
  'rudbeckia',
  'coneflower',
  'basil',
  'lavender',
  'fern',
  'ivy',
  'poppy',
  'daisy',
  'lupine',
  'grass',
  'reed',
  'lettuce'
]

describe('Planting beds', () => {
  it.each(species)('keeps %s grounded in a single bounded mesh even at high density', (plant) => {
    const k = new Kit()
    plantBed(k, plant, [2, 1, 3], 2.3, 0.9, 0.4, 42)
    k.finish()
    expect(k.root.children).toHaveLength(1)
    const bed = k.root.children[0] as T.Mesh
    expect(bed.position.toArray()).toEqual([2, 1, 3])
    const geo = bed.geometry
    expect(geo.index!.count / 3).toBeLessThan(7000)
    expect(geo.index!.array.every((n) => n < geo.getAttribute('position').count)).toBe(true)
    for (const name of ['position', 'normal', 'color', 'uv', 'flex'])
      expect(geo.getAttribute(name).array.every(Number.isFinite)).toBe(true)
    expect(geo.getAttribute('color').array.every((channel) => channel >= 0)).toBe(true)
    geo.computeBoundingBox()
    expect(geo.boundingBox!.min.y).toBeLessThanOrEqual(0)
    expect(geo.boundingBox!.max.y).toBeGreaterThan(0.15)
    k.dispose()
  })

  it('preserves seeded shapes across moves and shares one breeze and shadow material per kit', () => {
    const k = new Kit()
    for (const x of [0, 1]) plantBed(k, 'poppy', [x, 0, 0], 0.5, 0.5, 0.45, 123)
    const [a, b] = k.root.children as T.Mesh[]
    expect(a.geometry.getAttribute('position').array).toEqual(b.geometry.getAttribute('position').array)
    expect(b.material).toBe(a.material)
    expect(b.customDepthMaterial).toBe(a.customDepthMaterial)
    expect(k.ticks).toHaveLength(1)
    const release = vi.fn()
    a.customDepthMaterial!.addEventListener('dispose', release)
    k.dispose()
    expect(release).toHaveBeenCalledOnce()
    expect(k.ticks).toHaveLength(0)
  })
})
