import { describe, it, expect } from 'vitest'
import { Director, free } from '@ci-avatar/engine/walk'
import { SCENES } from '../scenes'
import { AvatarOptions, isRocketboxAvatar } from '../../avatar/AvatarOptions'
import {
  availableBeats,
  advance,
  beginning,
  chapter,
  fieldScene,
  episodes,
  castFor,
  prepareTurn,
  validProgress
} from './sceneCast'
import { buildField } from './fieldSet'

describe.each(SCENES)('journey in $label', (home) => {
  it('keeps a named cast and builds an explorable second location', () => {
    const partner = castFor(home.id)!.people[1].model
    if (partner) expect(isRocketboxAvatar(AvatarOptions[partner as keyof typeof AvatarOptions])).toBe(true)
    const field = fieldScene(home.id)
    const set = buildField(field)
    try {
      set.tick(3, ['radio-post', 'beacon'])
      expect(set.root.getObjectByName('Signal tower')).toBeDefined()
      expect(set.root.getObjectByName('Relay radio')).toBeDefined()
      expect(field.floorHeight!(0, -13)).toBeGreaterThan(1.6)
      expect(free(field.stage.start, field.stage.floor)).toBe(true)
    } finally {
      set.dispose()
    }
  })
  it.each([0, 1] as const)('can finish route %i by actually doing the six tasks', (choice) => {
    let p = beginning()
    const e = episodes[home.id]
    expect(e.routes[0][4]).not.toEqual(e.routes[1][4])
    for (const location of [home, fieldScene(home.id)]) {
      if (location !== home) {
        expect(chapter(home.id, p).travel).toBe(true)
        p = { ...p, away: true }
      }
      const { stage, id } = location
      const d = new Director(stage, {
        onEvent: (event) => {
          if (event.type === 'refused') throw new Error(JSON.stringify(event))
          if (event.type === 'done') p = advance(id, p, event.action)
        }
      })
      const frame = { viewer: { x: stage.start.x, z: stage.start.z + 3 }, look: Math.PI }
      d.tick(0, frame)
      for (let i = 0; i < 3; i++) {
        const step = p.step
        const arc = chapter(id, p)
        const target = arc.fork ? e.routes[choice][1] : arc.target
        const status = {
          using: d.using,
          placements: d.placements,
          carrying: d.carrying,
          busy: false,
          gesturing: false,
          seated: false
        }
        const turn = prepareTurn(
          location,
          castFor(id)!,
          status,
          { turns: [], notes: ['', ''] },
          '',
          'continue',
          false,
          '',
          step,
          p
        )
        expect(turn.choices).toContain(target)
        expect(advance(id, p, { do: 'stop' })).toBe(p)
        const action = availableBeats(location, status).find((b) => b.key === target)!
        d.order(action.actions)
        for (let j = 0; j < 3600; j++) {
          d.tick(1 / 60, frame)
          if (!d.busy) break
        }
        expect(d.busy, target).toBe(false)
        expect(free(d.position, stage.floor)).toBe(true)
        expect(p.step, target).toBe(step + 1)
        expect(validProgress(p)).toBe(true)
      }
    }
    expect(chapter(home.id, p).narrative).toBe(e.routes[choice][4])
    expect(p.step).toBe(6)
  })
})
