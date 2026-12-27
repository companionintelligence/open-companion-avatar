import { describe, it, expect } from 'vitest'
import { Director, distance, free } from '@ci-avatar/engine/walk'
import { guestMotion } from './guestMotion'
import { guestFloor, residentWalk } from './manualWalk'
import { companionWalk, routineGesture, routineWalk, routineStation, type Performance } from './performance'
import { isDiorama } from '../environmentTypes'
import { SCENES } from '../scenes'
import { completedKey, hasJourney, fieldScene } from './episodes'
import { availableBeats } from './sceneCast'
import { projectMark, routineBeat, routinePoint } from './routineStops'

const indexes = [0, 1, 2] as const
describe.each(SCENES.filter(hasJourney))('daily errands in $id', (home) => {
  it.each([false, true])('has three different working stops for each actor, away=%s', (away) => {
    const scene = away ? fieldScene(home.id) : home
    const { stage } = scene
    for (const actor of indexes) {
      const stops = new Set<string>()
      for (const slot of indexes) {
        const key = routineBeat(scene.id, away, actor, slot)
        const at = routinePoint(scene, actor, slot)
        expect(!!at, key).toBe(!!stage.things.length)
        if (at) {
          expect(free(at, stage.floor), key).toBe(true)
          const mark = projectMark(scene, at)
          expect(mark, key).toBeDefined()
          expect(free(mark!, stage.floor)).toBe(true)
          expect(distance(mark!, at)).toBeGreaterThan(0.9)
          expect(distance(mark!, at)).toBeLessThan(1.66)
          expect(routineGesture()(stage.things, mark, mark!, at)?.kind).toBe('inspect')
        }
        expect(['start-beacon', 'start-guest']).not.toContain(key)
        stops.add(key)
        let completed = false
        const director = new Director(stage, {
          onEvent(event) {
            if (event.type === 'refused') throw Error(JSON.stringify(event))
            if (event.type === 'done' && completedKey(event.action) === key) completed = true
          }
        })
        const frame = { viewer: { x: stage.start.x, z: stage.start.z + 3 }, look: Math.PI }
        director.tick(0, frame)
        const beat = availableBeats(scene, {
          using: director.using,
          placements: director.placements,
          busy: false,
          seated: false,
          gesturing: false
        }).find((b) => b.key === key)
        expect(beat, key).toBeDefined()
        director.order(beat!.actions)
        let nearest = Infinity
        for (let i = 0; i < 1800 && !completed; i++) {
          director.tick(1 / 30, frame)
          if (at) nearest = Math.min(nearest, distance(director.position, at))
        }
        expect(completed, key).toBe(true)
        // Large effects return the actor to the viewing mark before completion.
        if (at) expect(nearest, key).toBeLessThan(0.32)
      }
      expect(stops.size).toBe(3)
    }
  })
})

const dt = 1 / 30
it.each(SCENES.filter(hasJourney))('walks the local host to work and back in $id', (home) => {
  const field = fieldScene(home.id)
  const { stage } = field
  const table = stage.things.find((t) => t.id === 'guest')!
  const floor = guestFloor(stage.floor, table.at)
  const lead = stage.start
  const base = guestMotion(table.at, field.id)(0, lead, undefined, false, false).mark
  const walk = residentWalk(floor)
  let mark = base
  const work = routineWalk()
  for (const slot of indexes) {
    const at = routinePoint(field, 2, slot)!
    const job: Performance = { since: 0, routine: { role: 2, at } }
    for (let tick = 0; tick < 1500; tick++) {
      const stop = routineStation(job, 2, lead)
      const next = walk(base, dt, work(stop, mark, dt), lead, [])
      if (distance(mark, next) > 0.08 || !free(next, floor) || distance(next, lead) < 0.6)
        throw Error('Invalid step at ' + slot)
      mark = next
      if (distance(at, mark) < 0.02) break
    }
    expect(distance(at, mark), routineBeat(home.id, true, 2, slot)).toBeLessThan(0.25)
    const inspect = routineGesture()
    const signal = inspect(stage.things, at, mark)
    expect(signal?.kind).toBe('inspect')
    expect(inspect(stage.things, at, mark)).toBe(signal)
    expect(inspect(stage.things, undefined, mark)).toBeUndefined()
  }
  for (let tick = 0; tick < 1800 && mark !== base; tick++) {
    const next = walk(base, dt, work(undefined, mark, dt), lead, [])
    if (distance(mark, next) > 0.08 || !free(next, floor)) throw Error('Invalid return')
    mark = next
  }
  expect(mark).toBe(base)
})

it.each(SCENES.filter(hasJourney))('lets the partner attend to props and rejoin the lead in $id', (home) => {
  const { stage } = home
  const walk = companionWalk(stage.floor, stage.start, 1)!
  const lead = stage.start
  const task = routineWalk()
  const peer = isDiorama(home.id) ? companionWalk(stage.floor, lead, -1)?.(lead, dt) : undefined
  let previous = walk(lead, dt, peer)
  for (const slot of indexes) {
    const at = routinePoint(home, 1, slot)
    if (!at) continue
    const job: Performance = { since: 0, firstAt: peer, routine: { role: 1, at } }
    const stop = routineStation(job, 1, lead)
    if (!stop) {
      expect(distance(at, lead) < 0.88 || (!!peer && distance(at, peer) < 0.8)).toBe(true)
      continue
    }
    for (let tick = 0; tick < 1200; tick++) {
      const next = walk(lead, dt, peer, undefined, task(stop, previous, dt))
      if (distance(next, previous) > 0.09 || !free(next, stage.floor) || distance(next, lead) < 0.6)
        throw Error('Invalid partner step at ' + slot)
      previous = next
      if (distance(next, stop) < 0.18) break
    }
    expect(distance(previous, stop), routineBeat(home.id, false, 1, slot)).toBeLessThan(0.22)
  }
  for (let tick = 0; tick < 1200 && distance(previous, lead) > 1.8; tick++) previous = walk(lead, dt, peer)
  expect(distance(previous, lead)).toBeLessThan(1.81)
})

it('yields to explicit blocking, conversation and visitor actions', () => {
  const lead = { x: 0, z: 0 }
  const at = { x: 2, z: 2 }
  const show: Performance = { since: 0, routine: { role: 1, at } }
  expect(routineStation(show, 1, lead)).toBe(at)
  expect(routineStation(show, 2, lead)).toBeUndefined()
  expect(routineStation(show, 1, at)).toBeUndefined()
  for (const block of [
    { station: lead },
    { manual: {} },
    { approach: at },
    { addressing: true },
    { speaking: 0 as const },
    { guestSpeaking: true },
    { guestAt: at }
  ])
    expect(routineStation({ ...show, ...block }, 1, lead)).toBeUndefined()
})
