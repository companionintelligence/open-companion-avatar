import { describe, expect, it } from 'vitest'
import { distance, free, type Area } from '@ci-avatar/engine/walk'
import { storyAt } from '../dioramas/stories'
import { SCENES } from '../scenes'
import { worldPlans, worlds } from '../scenes/worlds'
import { isDiorama } from '../environmentTypes'
import { guestMotion } from './guestMotion'
import { fieldScene, hasJourney } from './episodes'
import { guestFloor, residentFloor, residentWalk } from './manualWalk'
import { companionWalk, speakerAt, type ManualWalk, type Performance } from './performance'

const held = (): ManualWalk => ({
  right: 0,
  forward: 0,
  look: Math.PI,
  moving: false
})
const dt = 1 / 30
const lead = { x: 0, z: 0 }
const room: Area = {
  bounds: [
    [
      { x: -4, z: -4 },
      { x: 4, z: -4 },
      { x: 4, z: 4 },
      { x: -4, z: 4 }
    ]
  ],
  circles: [],
  objects: []
}

describe('manually directing a supporting character', () => {
  it('uses the view heading, stops and holds on release, then regroups', () => {
    const walk = companionWalk(room, lead, 1)!
    const input = held()
    const tick = () => walk(lead, dt, undefined, undefined, input)
    const start = tick()
    input.right = 1
    let mark = start
    for (let i = 0; i < 64; i++) mark = tick()
    expect(mark.x).toBeGreaterThan(start.x + 1.2)
    expect(mark.z).toBeCloseTo(start.z)
    expect(mark.weight).toBeGreaterThan(0.92)
    expect(mark.distance).toBeGreaterThan(1.2)
    expect(input.moving).toBe(true)
    input.right = 0
    input.look = Math.PI / 2
    input.forward = 0.5
    const x = mark.x
    for (let i = 0; i < 30; i++) mark = tick()
    expect(mark.x - x).toBeCloseTo(0.54, 1)
    input.forward = 0
    const stop = tick()
    expect(input.moving).toBe(false)
    for (let i = 0; i < 80; i++) mark = tick()
    expect(mark).toEqual(stop)
    expect(mark.weight).toBe(0)
    for (let i = 0; i < 180; i++) mark = walk(lead, dt)
    expect(distance(mark, lead)).toBeLessThan(1.5)
  })

  it('walks around the lead and cancels stale routes on stick input, stop or refusal', () => {
    const walk = companionWalk(room, lead, 1)!
    let input = held()
    const tick = () => walk(lead, dt, undefined, undefined, input)
    const goal = { x: -2, z: 0 }
    input.target = goal
    let mark = tick()
    expect(input.moving).toBe(true)
    for (let i = 0; i < 250; i++) {
      mark = tick()
      expect(distance(mark, lead)).toBeGreaterThan(0.61)
    }
    expect(distance(mark, goal)).toBeLessThan(0.02)
    expect(input.target).toBeUndefined()
    expect(input.moving).toBe(false)
    input.target = { x: 1, z: 2 }
    tick()
    input.right = 1
    tick()
    expect(input.target).toBeUndefined()
    input.right = 0
    input.target = { x: 2, z: -1 }
    for (let i = 0; i < 20; i++) tick()
    input = held()
    const stop = tick()
    for (let i = 0; i < 60; i++) mark = tick()
    expect(mark).toEqual(stop)
    input.target = lead
    tick()
    expect(distance(input.target!, lead)).toBeGreaterThan(0.61)
    input.target = { x: 99, z: 77 }
    tick()
    expect(input.target).toBeUndefined()
    expect(input.moving).toBe(false)
  })

  it.each(SCENES.filter(hasJourney))('lets the guest leave and return behind the counter in $id', ({ id }) => {
    const { stage } = fieldScene(id)
    const table = stage.things.find((t) => t.id === 'guest')!
    const { mark: home } = guestMotion(table.at, id)(0, stage.start, undefined, false, false)
    const floor = guestFloor(stage.floor, table.at)
    expect(free(home, stage.floor)).toBe(false)
    expect(free(home, floor)).toBe(true)
    const walk = residentWalk(floor)
    const input = held()
    input.target = table.stand
    let last = home
    const advance = (manual?: ManualWalk) => {
      const mark = walk(home, dt, manual, stage.start, [])
      if (distance(mark, last) > 0.045 || !free(mark, floor)) throw new Error(JSON.stringify(mark))
      last = mark
      return mark
    }
    for (let i = 0; i < 290 && input.target; i++) advance(input)
    expect(distance(last, table.stand!)).toBeLessThan(0.02)
    expect(input.moving).toBe(false)
    for (let i = 0; i < 360; i++) if (advance() === home) break
    expect(last).toBe(home)
  })

  it.each(worlds)('both actors step out of a scripted handoff without jumping in $id', ({ id, stage }) => {
    if (!isDiorama(id)) throw Error(id)
    const spots = worldPlans[id].residents
    const floor = residentFloor(stage.floor, spots)
    const { a, b } = storyAt(id, 2.2)
    for (const [index, from] of [a, b].entries()) {
      const [x, z] = spots[index]
      const home = { x, z, yaw: 0, weight: 0, distance: 0 }
      const walk = residentWalk(floor)
      const input = index ? held() : undefined
      let last = from
      for (let i = 0; i < 300; i++) {
        const mark = walk(home, dt, input, stage.start, [], i ? undefined : from)
        if (distance(last, mark) > 0.045) throw Error(JSON.stringify({ last, mark }))
        last = mark
      }
      if (input) {
        expect(free(last, floor)).toBe(true)
        expect(distance(from, last)).toBeLessThan(0.25)
      } else expect(last).toBe(home)
    }
  })

  it.each(worlds)('brings a listener to the farthest story prop and back without a jump in $id', ({ id, stage }) => {
    if (!isDiorama(id)) throw Error(id)
    const spots = worldPlans[id].residents
    const floor = residentFloor(stage.floor, spots)
    const [x, z] = spots[0]
    const home = { x, z, yaw: 0, weight: 0, distance: 0 }
    const other = { x: spots[1][0], z: spots[1][1] }
    const far = stage.things
      .map((t) => t.stand!)
      .filter(Boolean)
      .sort((a, b) => distance(home, b) - distance(home, a))[0]
    const walk = residentWalk(floor)
    let last = home
    function tick(at?: typeof far) {
      const p = walk(home, dt, undefined, far, [other], undefined, at)
      expect(distance(p, last)).toBeLessThan(0.09)
      expect(free(p, floor)).toBe(true)
      expect(distance(p, far)).toBeGreaterThan(0.6)
      last = p
    }
    for (let i = 0; i < 1800 && distance(last, far) > 1.65; i++) tick(far)
    expect(distance(last, far)).toBeLessThan(1.66)
    for (let i = 0; i < 1800 && last !== home; i++) tick()
    expect(last).toBe(home)
  })

  it.each(worlds)('allows each resident to walk out of their reserved space in $id', ({ id, stage }) => {
    if (!isDiorama(id)) throw Error(id)
    const spots = worldPlans[id].residents
    const floor = residentFloor(stage.floor, spots)
    for (const [x, z] of spots) {
      const home = { x, z, yaw: 0, weight: 0, distance: 0 }
      expect(free(home, stage.floor)).toBe(false)
      expect(free(home, floor)).toBe(true)
      const walk = residentWalk(floor)
      const input = held()
      input.target = stage.things[0].stand
      let mark = home
      for (let i = 0; i < 290 && input.target; i++) mark = walk(home, dt, input, stage.start, [])
      expect(mark.distance).toBeGreaterThan(0.15)
      expect(input.moving).toBe(false)
    }
  })
})

it('leaves Maya a place at the lamp when she walks over from the herbs', () => {
  const { floor, things } = SCENES.find((s) => s.id === 'kitchen')!.stage
  const herbs = things.find((t) => t.id === 'herbs')!.stand!
  const lamp = things.find((t) => t.id === 'lamp')!.stand!
  const walk = companionWalk(floor, herbs, 1)!
  const input = held()
  input.target = { x: 1.55, z: -1.22 }
  let mark = walk(herbs, dt, undefined, undefined, input)
  for (let i = 0; i < 90; i++) mark = walk(herbs, dt, undefined, undefined, input)
  expect(distance(mark, lamp)).toBeLessThan(0.18)
  let closest = Infinity
  for (let i = 0; i < 100; i++) {
    const u = Math.max(0, Math.min(1, (i - 10) / 32))
    const lead = { x: herbs.x + (lamp.x - herbs.x) * u, z: herbs.z + (lamp.z - herbs.z) * u }
    mark = walk(lead, dt, undefined, undefined, undefined, undefined, lamp)
    closest = Math.min(distance(lead, mark), closest)
    expect(free(mark, floor)).toBe(true)
  }
  expect(closest).toBeGreaterThan(0.57)
  expect(distance(mark, lamp)).toBeGreaterThan(0.82)
})

it('holds a meeting point instead of walking past an approaching speaker', () => {
  const walk = companionWalk(room, lead, 1)!
  const speaker = { x: -1.2, z: 0.7 }
  const tick = () => walk(lead, dt, undefined, { x: 2.2, z: -1 }, undefined, undefined, undefined, speaker)
  const start = tick()
  let mark = start
  for (let i = 0; i < 60; i++) mark = tick()
  expect(distance(mark, start)).toBeLessThan(0.01)
  const desired = Math.atan2(speaker.x - mark.x, speaker.z - mark.z)
  expect(Math.cos(mark.yaw - desired)).toBeGreaterThan(0.97)
})

it('routes the companion around a guest on the way to a station', () => {
  const walk = companionWalk(room, lead, 1)!
  const guest = { x: 1.95, z: -0.35 }
  const station = { x: 3, z: -0.35 }
  const tick = () => walk(lead, dt, undefined, station, undefined, guest)
  let mark = tick()
  for (let i = 0; i < 230; i++) {
    mark = tick()
    expect(distance(mark, guest)).toBeGreaterThan(0.61)
  }
  expect(distance(mark, station)).toBeLessThan(0.1)
})

it('turns listeners towards whoever has the floor without making a speaker track themselves', () => {
  const show: Performance = {
    since: 0,
    firstAt: { x: 1, z: 0 },
    guestAt: { x: 0, z: 2 },
    listeningTo: { x: 0.5, z: 0 },
    speaking: 1
  }
  expect(speakerAt(show, 2, lead)).toBe(show.listeningTo)
  expect(speakerAt(show, 1, lead)).toBeUndefined()
  show.speaking = 0
  expect(speakerAt(show, 1, lead)).toBe(show.firstAt)
  show.guestSpeaking = true
  expect(speakerAt(show, 1, lead)).toBe(show.guestAt)
  show.waiting = { listener: 1, speaker: 0 }
  expect(speakerAt(show, 1, lead)).toBe(lead)
})

it('lets a guest pause mid-return to answer a wave, then resume from that spot', () => {
  const walk = residentWalk(room)
  const home = { x: 1, z: 0, distance: 0, yaw: 0, weight: 0 }
  const input = held()
  input.target = { x: 3, z: 0 }
  for (let n = 0; n < 160; n++) walk(home, dt, input, lead, [])
  for (let n = 0; n < 28; n++) walk(home, dt, undefined, lead, [])
  const listening = held()
  const stopped = walk(home, dt, listening, lead, [])
  expect(distance(stopped, home)).toBeGreaterThan(0.8)
  for (let n = 0; n < 90; n++) {
    const mark = walk(home, dt, listening, lead, [])
    expect(mark.weight).toBe(0)
    expect(distance(mark, stopped)).toBe(0)
  }
  let mark = stopped
  for (let n = 0; n < 300 && mark !== home; n++) mark = walk(home, dt, undefined, lead, [])
  expect(mark).toBe(home)
})
