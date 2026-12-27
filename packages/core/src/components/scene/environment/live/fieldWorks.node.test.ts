import * as T from 'three'
import { it, expect } from 'vitest'
import { Kit } from '../dioramas/kit'
import { disposeMuseum } from '../museum/kit'
import type { JourneyId } from '../environmentTypes'
import { fieldScene } from './episodes'
import { fieldWorks } from './fieldWorks'
import { grade, surveys } from './places'
import { counter } from './stations'

const ids = Object.keys(surveys) as JourneyId[]

it.each(ids)('installs either workshop result above the original %s worktop, inside its walk obstacle', (id) => {
  const scene = fieldScene(id)
  const [x, , z] = scene.stage.things.find((t) => t.id === 'desk')!.at
  const rect = scene.stage.floor.objects![0]
  expect(fieldWorks(scene, [2, 1, 0]).children).toHaveLength(0)
  const kit = new Kit()
  const work = counter(kit, id, [x, grade(id, x, z), z], true)
  kit.finish()
  work(true)
  const desk = kit.root.getObjectByName('Work counter')!
  desk.updateMatrixWorld(true)
  const instrument = new T.Box3()
  desk.traverse((part) => {
    if (part instanceof T.Mesh) instrument.expandByObject(part)
  })
  kit.dispose()
  const counts = [1, 2].map((result) => {
    const root = fieldWorks(scene, [2, 1, result])
    try {
      const fixture = root.getObjectByName('improvement-2')!
      expect(fixture).toBeDefined()
      const bounds = new T.Box3().setFromObject(root, true)
      expect(bounds.min.x).toBeGreaterThanOrEqual(rect[0].x)
      expect(bounds.max.x).toBeLessThanOrEqual(rect[1].x)
      expect(bounds.min.z).toBeGreaterThanOrEqual(rect[0].z)
      expect(bounds.max.z).toBeLessThanOrEqual(rect[2].z)
      const p = new T.Vector3()
      let headroom = Infinity,
        vertices = 0,
        draws = 0
      fixture.traverse((part) => {
        if (!(part instanceof T.Mesh)) return
        draws++
        const position = part.geometry.attributes.position
        vertices += position.count
        for (let i = 0; i < position.count; i++) {
          p.fromBufferAttribute(position, i).applyMatrix4(part.matrixWorld)
          if (Math.abs(p.x - x) < 1.22) headroom = Math.min(headroom, p.y - instrument.max.y)
        }
      })
      expect(draws).toBeLessThanOrEqual(2)
      expect(headroom).toBeGreaterThan(0.01)
      expect(bounds.max.y - instrument.max.y).toBeGreaterThan(0.65)
      return vertices
    } finally {
      disposeMuseum(root)
    }
  })
  // Each rival fits a separate working piece. The change is geometric, even
  // when the player cannot distinguish the two enamel colours.
  expect(counts[1]).toBeGreaterThan(counts[0])
})
