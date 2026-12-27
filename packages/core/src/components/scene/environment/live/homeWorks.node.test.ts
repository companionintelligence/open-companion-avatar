import { Box3, Mesh, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { free } from '@ci-avatar/engine/walk'
import { SCENES } from '../scenes'
import { disposeMuseum } from '../museum/kit'
import { hasJourney } from './episodes'
import { homeWorks } from './homeWorks'

describe.each(SCENES.filter(hasJourney))('home improvements in $id', (scene) => {
  it('installs only finished home projects, including both results independently', () => {
    expect(homeWorks(scene, [0, 0, 2]).children).toHaveLength(0)
    for (const slot of [0, 1]) {
      const work = homeWorks(scene, slot === 0 ? [2, 0, 1] : [0, 1, 0])
      expect(work.children.map((o) => o.name)).toEqual(['improvement-' + slot])
      disposeMuseum(work)
    }
  })

  it('batches each fixture, varies it with the relationship and leaves the floor walkable', () => {
    const signatures = new Set<string>()
    for (const style of [1, 2]) {
      const room = homeWorks(scene, [style, style, 0])
      expect(room.children).toHaveLength(2)
      for (const fixture of room.children) {
        expect(fixture.children.length).toBeGreaterThan(0)
        expect(fixture.children.length).toBeLessThanOrEqual(2)
        const box = new Box3().setFromObject(fixture, true)
        const scale = box.getSize(new Vector3())
        expect(scale.y).toBeGreaterThan(0.2)
        expect(scale.x).toBeGreaterThan(0.18)
        expect(scale.z).toBeGreaterThan(0.06)
        expect(scale.length()).toBeLessThan(4)
        const center = fixture.position,
          ground = scene.floorHeight?.(center.x, center.z) ?? 0
        expect(box.min.y).toBeGreaterThan(ground - 0.03)
        expect(free(center, scene.stage.floor), fixture.name).toBe(false)
        let count = 0,
          checksum = 0
        const point = new Vector3()
        fixture.traverse((mesh) => {
          if (!(mesh instanceof Mesh)) return
          const { position, color } = mesh.geometry.attributes
          count += position.count
          for (let i = 0; i < position.count; i++) {
            point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
            checksum += color.getX(i) + 2 * color.getY(i) + color.getZ(i) * 3
            if (point.y - ground < 1.84 && free(point, scene.stage.floor))
              throw Error(fixture.name + ' reaches walkable floor at ' + point.toArray().join(','))
          }
        })
        expect(count).toBeLessThan(72000)
        expect(Number.isFinite(checksum)).toBe(true)
        signatures.add(count + '-' + checksum)
      }
      disposeMuseum(room)
    }
    expect(signatures.size).toBe(4)
  })
})
