import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Director, free, hear, type StageEvent } from '@ci-avatar/engine/walk'
import { sceneFor, sceneInUrl } from '.'
import { fieldNote } from '../dioramas/director'
import { isDiorama } from '../environmentTypes'
import { worlds } from './worlds'

describe.each(worlds)('$label as an interactive gallery world', ({ stage, id, look }) => {
  it('has a local recording for every named stop and interaction', () => {
    if (!isDiorama(id)) throw Error('A world must have a story')
    for (const thing of stage.things) {
      expect(fieldNote(id, thing.line!)?.words).toBe(thing.line)
      if (thing.use) expect(fieldNote(id, thing.use.line)?.words).toBe(thing.use.line)
    }
  })
  it('waits until the companion is beside the distant building to describe it', () => {
    const destination = stage.things[3]
    const lines: string[] = []
    const actor = new Director(stage, {
      onEvent(event) {
        if (event.type !== 'say') return
        const stand = destination.stand!
        expect(Math.hypot(actor.position.x - stand.x, actor.position.z - stand.z)).toBeLessThan(.15)
        lines.push(event.line)
      }
    })
    actor.order([{ do: 'show', what: destination.id }])
    for (let step = 0; step < 1800 && !lines.length; step++) {
      actor.tick(1/60, { viewer: { x: stage.start.x, z: stage.start.z + look.cameraDistance }, look: Math.PI })
    }
    expect(lines).toEqual([destination.line])
  })
  it('opens the registered scene, delivers the prop and operates both fixtures by name', () => {
    expect(sceneFor(sceneInUrl('?env=' + id)).stage).toBe(stage)
    const failed: StageEvent[] = []
    const actor = new Director(stage, {
      onEvent: event => { if (event.type === 'refused') failed.push(event) }
    })
    const frame = { viewer: { x: stage.start.x, z: stage.start.z + look.cameraDistance }, look: Math.PI }
    actor.tick(0, frame)
    let held = false
    function ask(words: string) {
      const { actions, question } = hear(words, actor.vocabulary())
      expect(question, words).toBe('')
      expect(actions.length, words).toBeGreaterThan(0)
      actor.order(actions)
      let clear = true
      for (let i = 0; i < 1800; i++) {
        actor.tick(1 / 60, frame)
        clear &&= free(actor.position, stage.floor)
        held ||= actor.carrying === 'parcel'
        if (!actor.busy) break
      }
      expect(actor.busy, words).toBe(false)
      expect(clear, words).toBe(true)
      expect(failed, words).toEqual([])
    }
    const [item, source, receiver] = stage.things
    ask(`Take the ${item.label} to the ${receiver.label}`)
    expect(held).toBe(true)
    expect(actor.item(item.id)?.at).toEqual(receiver.slot?.at)
    for (const thing of stage.things) {
      if (!thing.use) continue
      ask(thing.use.on)
      expect(actor.using).toContain(thing.id)
      ask(thing.use.off)
      expect(actor.using).not.toContain(thing.id)
    }
    ask(`Take the ${item.label} to the ${source.label}`)
    expect(actor.item(item.id)?.at).toEqual(item.at)
    for (const thing of stage.things) ask(`Show me the ${thing.label}`)
    actor.order(hear('Sit on the bench', actor.vocabulary()).actions)
    for (let i = 0; i < 1800 && actor.posture !== 'seated'; i++) actor.tick(1/60, frame)
    expect(actor.posture).toBe('seated')
    ask('Stand up')
    expect(actor.posture).toBe('stand')
  })
  it('ends both errands of its scenario in time at one frame a second, as without a graphics card', () => {
    const scenario = readFileSync(new URL('../../../../../../../tests/scenarios/dioramas.spec.ts', import.meta.url), 'utf8')
    const seconds = Number(scenario.match(/patience = ([\d_]+)$/m)?.[1].replaceAll('_', '')) / 1000
    const actor = new Director(stage)
    const frame = { viewer: { x: stage.start.x, z: stage.start.z + look.cameraDistance }, look: Math.PI }
    actor.tick(0, frame)
    function frames(done: () => boolean) {
      let count = 0
      for (; !done() && count < 1800; count++) actor.tick(1, frame)
      return count
    }
    const [item, , receiver] = stage.things
    actor.order([{ do: 'fetch', what: item.id, to: receiver.id }, { do: 'use', what: receiver.id, on: true }])
    expect(frames(() => actor.using.includes(receiver.id))).toBeLessThan(seconds)
    frames(() => !actor.busy)
    actor.order([{ do: 'use', what: 'searchlight', on: true }])
    expect(frames(() => actor.using.includes('searchlight'))).toBeLessThan(seconds)
  })
})
