import * as T from 'three'
import { describe, expect, it } from 'vitest'
import { Kit } from '../dioramas/kit'
import { SCENES } from '../scenes'
import { fieldScene, hasJourney } from './episodes'
import { paving } from './surfaces'

const journeys = SCENES.filter(hasJourney)

describe('Destination surfaces', () => {
  it('gives every site a different surface and releases each ground mesh', () => {
    const names = new Set<string>()
    for (const { id } of journeys) {
      const k = new Kit()
      paving(k, id)
      const floor = k.root.children.find((c) => c instanceof T.Mesh && c.geometry instanceof T.PlaneGeometry) as T.Mesh
      expect(floor.name).toBeTruthy()
      names.add(floor.name)
      let disposed = false
      floor.geometry.addEventListener('dispose', () => {
        disposed = true
      })
      k.dispose()
      expect(disposed).toBe(true)
    }
    expect(names.size).toBe(journeys.length)
  })
  it.each(journeys)(
    'keeps the authored site plan on grade at the start, walls and interaction points in $label',
    ({ id }) => {
      const scene = fieldScene(id)
      const k = new Kit()
      try {
        paving(k, id)
        k.finish()
        const locations = [
          scene.stage.start,
          ...scene.stage.floor.bounds.flat(),
          ...scene.stage.things.map((t) => t.stand!)
        ]
        for (const { x, z } of locations) {
          const ray = new T.Raycaster(new T.Vector3(x, 10, z), new T.Vector3(0, -1, 0))
          const hit = ray.intersectObject(k.root)[0]
          expect(hit.point.y).toBeCloseTo(scene.floorHeight!(x, z), 2)
          expect(hit.uv1!.x).toBeCloseTo((x + 15.5) / 31)
          expect(hit.uv1!.y).toBeCloseTo((12.5 - z) / 32)
        }
      } finally {
        k.dispose()
      }
    }
  )
})
