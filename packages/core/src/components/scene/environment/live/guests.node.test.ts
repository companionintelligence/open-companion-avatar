import { describe, it, expect } from 'vitest'
import { Director, free } from '@ci-avatar/engine/walk'
import { SCENES } from '../scenes'
import {
  fieldScene,
  castFor,
  availableBeats,
  chapter,
  beginning,
  advance,
  guestFor,
  hasJourney,
  validProgress,
  speakingCast,
  prepareTurn
} from './sceneCast'

it('provides 21 individually voiced guest roles with their own workstations', () => {
  const guests = SCENES.filter(hasJourney).map(({ id }) => guestFor(id))
  expect(guests).toHaveLength(21)
  for (const field of ['name', 'voice', 'role', 'personality', 'model'] as const) {
    expect(new Set(guests.map((guest) => guest[field])).size).toBe(guests.length)
  }
  const stations = SCENES.filter(hasJourney).map(
    ({ id }) => fieldScene(id).stage.things.find((t) => t.id === 'guest')!
  )
  expect(new Set(stations.map(({ label }) => label)).size).toBe(guests.length)
})

describe.each(SCENES.filter(hasJourney))('workbench in $label', ({ id }) => {
  it('permits a visit from the main objective and continues the story after both guest answers', () => {
    const scene = fieldScene(id)
    const cast = castFor(id)!
    const guest = guestFor(id)
    const trio = [...cast.people, guest]
    expect(new Set(trio.map((p) => p.voice)).size).toBe(3)
    expect(new Set(trio.map((p) => p.name)).size).toBe(3)
    const { stage } = scene
    const prop = stage.things.find((t) => t.id === 'guest')!
    const station = stage.things.find((t) => t.id === 'radio-post')!
    const d = new Director(stage, {
      onEvent: (event) => {
        if (event.type === 'refused') throw Error(JSON.stringify(event))
        if (event.type === 'done') progress = advance(id, progress, event.action)
      }
    })
    const frame = { viewer: { x: stage.start.x, z: stage.start.z + 3 }, look: Math.PI }
    let progress = { ...beginning(), away: true, step: 3, choice: 1 as const } as ReturnType<typeof beginning>
    d.tick(0, frame)
    const state = {
      using: d.using,
      gesturing: false,
      seated: false,
      busy: false,
      placements: d.placements,
      carrying: d.carrying
    }
    const meet = availableBeats(scene, state).find((b) => b.key === 'start-guest')!
    const run = () => {
      for (let j = 0; j < 3600; j++) {
        d.tick(1 / 60, frame)
        if (!d.busy) break
      }
      expect(d.busy).toBe(false)
      expect(free(d.position, stage.floor)).toBe(true)
    }
    d.order([{ do: 'use', what: 'radio-post', on: true }])
    run()
    expect(Math.hypot(d.position.x - station.stand!.x, d.position.z - station.stand!.z)).toBeLessThan(0.3)
    expect(progress.step).toBe(4)
    d.order(meet.actions)
    run()
    expect(d.using).toContain('guest')
    expect(progress.guest).toBe('asked')
    expect(Math.hypot(d.position.x - prop.stand!.x, d.position.z - prop.stand!.z)).toBeLessThan(0.3)
    expect(progress.step).toBe(4)
    const lines = new Set<string>()
    for (const guestIndex of [0, 1] as const) {
      const chosen = { ...progress, guest: guestIndex }
      const side = chapter(id, chosen)
      expect(side.assignment).toBe(true)
      expect(validProgress(chosen)).toBe(true)
      const words = guest.name + ', what now?'
      const pair = speakingCast(id, cast, true, words)
      const request = prepareTurn(
        scene,
        pair,
        state,
        { turns: [], notes: ['', ''] },
        words,
        'visitor',
        false,
        '',
        0,
        chosen
      )
      expect(request.guest).toBe(guest.name)
      expect(request.first).toBe(1)
      expect(request.system).toContain(side.outcome)
      const end = advance(id, advance(id, chosen, { do: 'use', what: 'desk', on: true }), {
        do: 'use',
        what: 'beacon',
        on: true
      })
      expect(end.step).toBe(6)
      expect(chapter(id, end).outcome).toBe(side.outcome)
      lines.add(side.outcome)
    }
    expect(lines.size).toBe(2)
  })
})
