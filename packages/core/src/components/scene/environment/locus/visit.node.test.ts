import { Director, distance, free, hear, type StageEvent } from '@ci-avatar/engine/walk'
import { describe, expect, it } from 'vitest'
import { guideReply } from '../../../../services/llm/config/guide'
import { LOCUS_SCENES, locusInUrl } from '../../../gallery/locusScenes'
import { layouts } from './layouts'
import { stories } from './stories'
import { locusVisit, suggestedGuide } from './visit'

it('ignores unknown visits and respects explicit room and studio links', () => {
  for (const search of ['?gallery=locus', '?locus=unknown', '?locus=reef&env=kitchen', '?studio=1&locus=reef']) {
    expect(locusInUrl(search)).toBeUndefined()
  }
})

describe.each(LOCUS_SCENES)('$title with a companion', ({ id, title }) => {
  const story = stories[id]
  const { floor, distance: cameraDistance, left, right } = layouts[story.room]
  const show = 'Show me the ' + story.sight

  it('opens the same stage as the gallery card on each render', () => {
    expect(locusInUrl('?locus=' + id)).toBe(id)
    const scene = locusVisit(id)
    expect(locusVisit(id)).toBe(scene)
    expect(scene.locus).toBe(id)
    expect(scene.title).toBe(title)
    expect(suggestedGuide(id)).toMatch(/^\/assets\/avatars\//)
    expect(scene.look.portraitCameraDistance).toBe(cameraDistance)
    expect(scene.look.cameraDistance).toBe(cameraDistance)
    expect(scene.stage.floor).toEqual(floor)
    expect(scene.stage.things.map(({ id }) => id)).toEqual(['view', 'signal'])
    expect(scene.stage.things[0].stand).toEqual(left)
    expect(scene.stage.things[1].stand).toEqual(right)
  })

  it('offers the view and gives a specific answer without a model', () => {
    const scene = locusVisit(id)
    const asks = scene.guide?.asks.map(({ ask }) => ask.toLowerCase())
    expect(asks).toContain(show.toLowerCase())
    expect(asks).toContain(story.question.toLowerCase())
    const { question, actions } = hear(story.question, new Director(scene.stage).vocabulary())
    expect(actions).toEqual([])
    expect(guideReply(scene, question)?.response).toBe(story.answer)
  })

  it('walks to the view, tells the clue and operates the signal by hand', () => {
    const { stage } = locusVisit(id)
    const events: StageEvent[] = []
    const actor = new Director(stage, { onEvent: (event) => events.push(event) })
    const frame = { viewer: { x: 0, z: cameraDistance }, look: Math.PI }
    actor.tick(0, frame)

    function ask(text: string) {
      const { actions, question } = hear(text, actor.vocabulary())
      expect(question, text).toBe('')
      expect(actions, text).toHaveLength(1)
      events.length = 0
      actor.order(actions)
      let clear = true
      let touched = false
      for (let tick = 0; tick < 1800; tick++) {
        actor.tick(1 / 60, frame)
        clear &&= free(actor.position, floor)
        touched ||= Boolean(actor.touch) && distance(actor.position, right) < 0.16
        if (!actor.busy) break
      }
      expect(actor.busy, text).toBe(false)
      expect(clear, text).toBe(true)
      expect(events.filter((event) => event.type === 'refused'), text).toEqual([])
      return touched
    }

    ask(show)
    expect(distance(actor.position, left)).toBeLessThan(0.16)
    expect(events).toContainEqual({ type: 'say', line: story.clue })
    expect(ask('Turn on the signal')).toBe(true)
    expect(actor.using).toContain('signal')
    expect(events).toContainEqual({ type: 'say', line: story.response })
    expect(ask('Turn off the signal')).toBe(true)
    expect(actor.using).not.toContain('signal')
  })
})
