import { clear, Director, distance, free, hear, personalSpace, route, type StageEvent } from '@ci-avatar/engine/walk'
import { expect, it } from 'vitest'
import { LOCUS_SCENES } from '../../../gallery/locusScenes'
import { facingAvatar } from '../../xr/visitor'
import { locusVisit } from './visit'
import { layouts } from './layouts'

it.each(Object.entries(layouts))('%s has a return path between every pair of stops', (_, room) => {
  const home = { x: 0, z: 0 }
  const visitor = { x: 0, z: room.distance }
  const stops = [home, room.left, room.right]
  for (const from of stops) {
    expect(free(from, room.floor)).toBe(true)
    expect(distance(from, visitor)).toBeGreaterThan(personalSpace)
    for (const to of stops) {
      if (from === to) continue
      const steps = route(from, to, room.floor)
      expect(steps[0]).toEqual(from)
      expect(steps.at(-1)).toEqual(to)
      for (let i = 1; i < steps.length; i++) {
        expect(clear(steps[i - 1], steps[i], room.floor)).toBe(true)
      }
    }
  }
})

// In VR the visitor stands on the floor. The screen camera is farther away
// in most rooms and does not block the path between the view and the lamp.
it.each(LOCUS_SCENES)('$title keeps the signal reachable past a headset visitor', ({ id }) => {
  const { stage } = locusVisit(id)
  const viewer = facingAvatar(stage.start, stage.floor)
  const frame = { viewer, look: viewer.yaw, view: 0.95 }
  const events: StageEvent[] = []
  const actor = new Director(stage, { solid: true, onEvent: (event) => events.push(event) })
  actor.tick(0, frame)

  for (const [thing, command] of [
    [stage.things[0], 'Show me the view'],
    [stage.things[1], 'Turn on the signal']
  ] as const) {
    const { actions } = hear(command, actor.vocabulary())
    expect(actions).toHaveLength(1)
    actor.order(actions)
    let nearest = Infinity
    for (let tick = 0; tick < 1800; tick++) {
      actor.tick(1 / 60, frame)
      nearest = Math.min(nearest, distance(actor.position, viewer))
      if (!actor.busy) break
    }
    expect(actor.busy).toBe(false)
    expect(nearest).toBeGreaterThanOrEqual(personalSpace)
    expect(events.filter((event) => event.type === 'refused')).toEqual([])
    expect(distance(actor.position, thing.stand!)).toBeLessThan(0.16)
  }
  expect(actor.using).toContain('signal')
})
