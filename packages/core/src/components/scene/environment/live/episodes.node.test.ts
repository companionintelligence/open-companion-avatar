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
  hasJourney,
  prepareTurn,
  validProgress
} from './sceneCast'
import { surveys, stalls } from './places'
import { fieldStories } from './fieldStories'
import { buildField } from './fieldSet'

const journeys = SCENES.filter(hasJourney)
it('has a distinct landmark, working finale, terrain profile and light direction for each environment', () => {
  expect(journeys).toHaveLength(21)
  for (const key of ['structure', 'effect', 'sun', 'crest'] as const)
    expect(new Set(journeys.map((s) => String(surveys[s.id][key]))).size).toBe(journeys.length)
  expect(new Set(journeys.map((s) => fieldStories[s.id].finish)).size).toBe(journeys.length)
})
describe.each(journeys)('journey in $label', (home) => {
  it('keeps a named cast and builds an explorable second location', () => {
    const partner = castFor(home.id)!.people[1].model
    if (partner) expect(isRocketboxAvatar(AvatarOptions[partner as keyof typeof AvatarOptions])).toBe(true)
    const field = fieldScene(home.id)
    const set = buildField(field)
    try {
      const data = surveys[home.id]
      expect(set.root.getObjectByName(data.structure)).toBeDefined()
      expect(set.root.getObjectByName(data.effect)).toBeDefined()
      expect(field.stage.floor.objects).toHaveLength(stalls(home.id).length + 1)
      expect(field.floorHeight!(data.summit, -13)).toBeCloseTo(data.crest)
      for (const t of field.stage.things) expect(free(t.stand!, field.stage.floor), t.id).toBe(true)
      set.tick(3, ['radio-post', 'beacon'])
      expect(set.root.getObjectByName('Signal tower')).toBeDefined()
      expect(set.root.getObjectByName('Relay radio')).toBeDefined()
      expect(field.floorHeight!(0, -13)).toBeGreaterThan(1.6)
      expect(free(field.stage.start, field.stage.floor)).toBe(true)
    } finally {
      set.dispose()
    }
  })
  it.each([
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1]
  ] as const)('completes both decisions %i / %i through the director', (choice, plan) => {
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
        if (step === 4) {
          const before = chapter(id, p)
          expect(before.assignment).toBe(true)
          expect(before.discovery).toBe('')
          expect(before.plans[0]).not.toBe(before.plans[1])
          p = { ...p, plan }
          expect(chapter(id, p).target).toBe(before.tasks[plan])
        }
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
    expect(p.plan).toBe(plan)
    expect(chapter(home.id, p).discovery).toBe(plan ? fieldStories[home.id].outreach : fieldStories[home.id].bench)
    expect(chapter(home.id, p).travel).toBe(true)
    const returned = { ...p, away: false }
    expect(validProgress({ ...returned, step: 7 })).toBe(false)
    for (const resolution of [0, 1] as const) {
      p = returned
      const arc = chapter(home.id, p)
      const job = arc.returnStory.options[resolution]
      expect(new Set(arc.returnTasks).size).toBe(2)
      expect(arc.homeFork).toBe(true)
      const d = new Director(home.stage, {
        onEvent(event) {
          if (event.type === 'refused') throw new Error(JSON.stringify(event))
          if (event.type === 'done') p = advance(home.id, p, event.action)
        }
      })
      const frame = { viewer: { x: home.stage.start.x, z: home.stage.start.z + 3 }, look: Math.PI }
      d.tick(0, frame)
      for (const target of [job.first, job.last]) {
        expect(advance(home.id, p, { do: 'stop' })).toBe(p)
        const status = {
          using: d.using,
          placements: d.placements,
          carrying: d.carrying,
          busy: false,
          gesturing: false,
          seated: false
        }
        const turn = prepareTurn(
          home,
          castFor(home.id)!,
          status,
          { turns: [], notes: ['', ''] },
          '',
          'continue',
          false,
          '',
          6,
          p
        )
        expect(turn.choices).toContain(target)
        d.order(availableBeats(home, status).find((b) => b.key === target)!.actions)
        for (let tick = 0; tick < 3600; tick++) {
          d.tick(1 / 60, frame)
          if (!d.busy) break
        }
        expect(p.resolution).toBe(resolution)
        expect(validProgress(p)).toBe(true)
        expect(free(d.position, home.stage.floor)).toBe(true)
      }
      expect(p.step).toBe(8)
      expect(chapter(home.id, p).narrative).toBe(job.result)
    }
  })
})
