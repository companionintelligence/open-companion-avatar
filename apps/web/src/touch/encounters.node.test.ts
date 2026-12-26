import { describe, expect, it } from 'vitest'
import { Director, distance, free } from '@ci-avatar/engine/walk'
import { SCENES } from '../../../../packages/core/src/components/scene/environment/scenes'
import {
  fieldScene,
  hasJourney
} from '../../../../packages/core/src/components/scene/environment/live/episodes'
import { encounters, fieldEncounters, studioMarks } from './encounters'

it('has a distinct hook and title in all 21 worlds and all 17 supported outings', () => {
  const ids = SCENES.map((scene) => scene.id).sort()
  const outings = SCENES.filter(hasJourney)
    .map((scene) => scene.id)
    .sort()
  expect(ids).toHaveLength(21)
  expect(outings).toHaveLength(17)
  expect(Object.keys(encounters).sort()).toEqual(ids)
  expect(Object.keys(fieldEncounters).sort()).toEqual(outings)
  const stories = [...Object.values(encounters), ...Object.values(fieldEncounters)]
  for (const field of ['title', 'hook'] as const) {
    expect(new Set(stories.map((story) => story[field])).size).toBe(stories.length)
  }
})

const locations = [
  ...SCENES.map((scene) => ({ scene, story: encounters[scene.id] })),
  ...SCENES.filter(hasJourney).map((scene) => ({
    scene: fieldScene(scene.id),
    story: fieldEncounters[scene.id]
  }))
]

describe.each(locations)('$story.title', ({ scene, story }) => {
  it('offers two different playable paths and outcomes', () => {
    const [a, b] = story.choices
    expect(a.first.prop).not.toBe(b.first.prop)
    expect(a.then.reply).not.toBe(b.then.reply)
    const steps = story.choices.flatMap((choice) => [choice.first, choice.then])
    expect(new Set(steps.map((step) => step.label)).size).toBe(4)
    for (const step of steps) {
      expect(step.label.length).toBeLessThanOrEqual(25)
      expect(step.line.trim()).not.toBe('')
      expect(step.reply.trim()).not.toBe('')
    }
  })

  it.each(story.choices)(
    'can walk from the start to $first.label and then $then.label',
    ({ first, then }) => {
      const { floor, start, things } = scene.stage
      const actor = new Director(scene.stage)
      const viewer = { x: start.x, z: start.z + 3 }
      for (const { prop, activate } of [first, then]) {
        const thing = things.find(({ id }) => id === prop)
        const mark = scene.id === 'none' && !things.length && (prop === 'left' || prop === 'right')
        const stand = mark ? studioMarks[prop] : thing?.stand
        if (!stand) throw new Error('No standing point for ' + prop)
        expect(free(stand, floor), prop).toBe(true)
        expect(distance(actor.position, stand), prop).toBeGreaterThan(0.25)
        actor.order({ do: 'there' })
        for (let tick = 0; tick < 1800; tick++) {
          actor.tick(1 / 60, { aim: stand, viewer, look: Math.PI })
          if (!actor.busy) break
        }
        expect(actor.busy, prop).toBe(false)
        expect(distance(actor.position, stand), prop).toBeLessThan(0.08)
        if (activate !== undefined) {
          expect(activate).toBe(true)
          expect(thing?.use, prop).toBeDefined()
          expect(['guest', 'receiver']).not.toContain(prop)
          // The old gate opens with lit bowls. A visitor can douse them before starting the story.
          if (thing?.use?.running) {
            expect(actor.using).toContain(prop)
            expect(actor.operateAt(prop, false, actor.position), prop).toBe(true)
            expect(actor.using).not.toContain(prop)
          }
          expect(actor.operateAt(prop, true, actor.position), prop).toBe(true)
          expect(actor.using).toContain(prop)
        }
      }
    }
  )
})
