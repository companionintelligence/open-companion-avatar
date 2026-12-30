import { describe, expect, it } from 'vitest'
import { Director, distance, free, radius, segmentDistance, type Stage } from '@ci-avatar/engine/walk'
import { placeCatTree } from './treePlacement'

const square = (half: number, x = 0, z = 0) => [
  { x: x - half, z: z - half },
  { x: x + half, z: z - half },
  { x: x + half, z: z + half },
  { x: x - half, z: z + half }
]
const room = (yaw = 0): Stage => ({
  start: { x: 0, z: 0, yaw },
  floor: { bounds: [square(4)], objects: [], circles: [] },
  things: [],
  seats: []
})

describe('animal room furniture', () => {
  it('rotates with the entrance, reserves the full base and leaves the human room unchanged', () => {
    const stage = room(Math.PI / 2)
    const place = placeCatTree(stage)!
    const circle = place.stage.floor.circles.at(-1)!
    expect(circle.z).toBeGreaterThan(0)
    expect(circle.x).toBeLessThan(0)
    expect(distance(circle, place)).toBe(0)
    expect(circle.radius).toBeGreaterThanOrEqual(Math.hypot(0.315, 0.23) * place.scale)
    expect(free(stage.start, place.stage.floor)).toBe(true)
    expect(free(place, place.stage.floor)).toBe(false)
    expect(free(place, stage.floor)).toBe(true)
    expect(stage.floor.circles).toEqual([])
  })

  it('switches sides for a blocked base and omits the tree if furniture or walls leave no safe spot', () => {
    const stage = room()
    stage.floor.objects.push(square(0.28, -1.25, -0.24))
    expect(placeCatTree(stage)!.x).toBeGreaterThan(0)
    stage.floor.circles.push({ x: 1.29, z: -0.23, radius: 0.3 })
    expect(placeCatTree(stage)).toBeUndefined()
    expect(stage.floor.circles).toHaveLength(1)
    const narrow = room()
    narrow.floor.bounds = [square(1.16)]
    expect(placeCatTree(narrow)).toBeUndefined()
  })

  it('routes a real walker around the tree to a point on its far side', () => {
    const place = placeCatTree(room())!
    const tree = place.stage.floor.circles.at(-1)!
    const actor = new Director(place.stage)
    const aim = { x: 2.4 * tree.x, z: 2.4 * tree.z }
    const input = { viewer: { x: 0, z: 2.5 }, look: Math.PI, aim }
    actor.tick(0, input)
    expect(segmentDistance(tree, actor.position, aim)).toBeLessThan(tree.radius)
    actor.order({ do: 'there' })
    let nearest = Infinity
    for (let i = 0; i < 300; i++) {
      const before = { ...actor.position }
      actor.tick(0.05, input)
      nearest = Math.min(nearest, segmentDistance(tree, before, actor.position))
    }
    expect(nearest).toBeGreaterThanOrEqual(tree.radius + radius)
    expect(distance(actor.position, aim)).toBeLessThan(0.1)
  })
})
