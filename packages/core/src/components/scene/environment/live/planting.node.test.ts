import { describe, expect, it } from 'vitest'
import { Director, distance, free } from '@ci-avatar/engine/walk'
import { SCENES } from '../scenes'
import { guestMotion } from './guestMotion'
import { guestFloor, residentWalk, type ManualWalk } from './manualWalk'
import { companionWalk } from './performance'
import { bedsFor, habitats } from './planting'
import { fieldScene, availableBeats, hasJourney } from './sceneCast'

const journeys = SCENES.filter(hasJourney)

it('gives each cast its own botanical discovery', () => {
  for (const key of ['label', 'line'] as const)
    expect(new Set(journeys.map(({ id }) => habitats[id][key])).size).toBe(journeys.length)
})

describe.each(journeys)('planting in $label', ({ id }) => {
  it('keeps planted areas apart from one another and the working sets', () => {
    const beds = bedsFor(id)
    const { floor } = fieldScene(id).stage
    for (const bed of beds) {
      expect(free(bed, floor)).toBe(false)
      const other = floor.circles.filter((c) => c.x !== bed.x || c.z !== bed.z)
      expect(other).toHaveLength(floor.circles.length - 1)
      expect(free(bed, { ...floor, circles: other }, bed.radius - 0.3), JSON.stringify(bed)).toBe(true)
    }
    if (habitats[id].grove) expect(beds.some((b) => b.tree)).toBe(true)
    else expect(beds.every((b) => !b.tree)).toBe(true)
  })
  it('leaves the inspection mark reachable for the guest while both companions wait at the entrance', () => {
    const { stage } = fieldScene(id)
    const { floor, start } = stage
    const table = stage.things.find((thing) => thing.id === 'guest')!
    const target = stage.things.find((thing) => thing.id === 'garden')!.stand!
    const partner = companionWalk(floor, start, 1)!(start, 0)
    const { mark: home } = guestMotion(table.at, id)(0, start, undefined, false, false)
    const walk = residentWalk(guestFloor(floor, table.at))
    const input: ManualWalk = { forward: 0, right: 0, look: Math.PI, moving: false, target }
    let at = home
    for (let i = 0; i < 900 && input.target; i++) at = walk(home, 1 / 30, input, start, [partner])
    expect(input.moving).toBe(false)
    expect(distance(at, target)).toBeLessThan(0.32)
  })

  it('walks to the story specimen and presents it from a clear mark', () => {
    const scene = fieldScene(id)
    const { stage } = scene
    const item = stage.things.find((t) => t.id === 'garden')!
    expect(item.line).toBe(habitats[id].line)
    expect(item.label).toBe(habitats[id].label)
    let done = false
    const d = new Director(stage, {
      onEvent: (event) => {
        if (event.type === 'refused') throw new Error(JSON.stringify(event))
        if (event.type === 'done' && event.action.do === 'show' && event.action.what === 'garden') done = true
      }
    })
    const frame = { viewer: { x: stage.start.x, z: stage.start.z + 3 }, look: Math.PI }
    d.tick(0, frame)
    const cue = availableBeats(scene, {
      using: d.using,
      carrying: d.carrying,
      placements: d.placements,
      busy: false,
      gesturing: false,
      seated: false
    }).find((v) => v.key === 'show-garden')!
    d.order(cue.actions)
    for (let i = 0; i < 1800; i++) {
      d.tick(1 / 60, frame)
      if (!d.busy) break
    }
    expect(done).toBe(true)
    expect(free(d.position, stage.floor)).toBe(true)
    expect(Math.hypot(d.position.x - item.stand!.x, d.position.z - item.stand!.z)).toBeLessThan(0.28)
  })
})
