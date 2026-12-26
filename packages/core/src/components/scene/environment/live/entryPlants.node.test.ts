import { Box3, Mesh, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { Kit } from '../dioramas/kit'
import { SCENES } from '../scenes'
import { entryPlants } from './entryPlants'
import { hasJourney } from './episodes'
import { habitats } from './planting'

describe('Opening vegetation', () => {
  it.each(SCENES.filter(hasJourney))('connects $label to its garden without covering story targets', ({ id, stage }) => {
    const kit = new Kit()
    try {
      entryPlants(kit, id)
      kit.finish()
      expect(kit.root.getObjectByName('Planting · ' + habitats[id].greens[0])).toBeInstanceOf(Mesh)
      const { x, z } = stage.start
      kit.root.traverse((node) => {
        if (!(node instanceof Mesh) || !node.name.startsWith('Planting · ')) return
        const bounds = new Box3().setFromObject(node)
        expect(bounds.distanceToPoint(new Vector3(x, 1, z))).toBeGreaterThan(0.55)
        for (const { at, label } of stage.things) {
          expect(bounds.distanceToPoint(new Vector3(...at)), label).toBeGreaterThan(0.04)
        }
      })
    } finally {
      kit.dispose()
    }
  })
})
