import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Stage, StageEvent } from '@ci-avatar/engine/walk'
import {
  StageState,
  aimAt,
  aimed,
  asksToStop,
  awaitAvatar,
  begin,
  direct,
  director,
  enterStage,
  fitUnder,
  leaveStage,
  onStageEvent,
  sensedFloor,
  setSensedFloor,
  setStageStatus,
  sight,
  takeOrders
} from './stageService'
import { leaveRealRoom, setRealRoom } from './realRoom'
import { COMING, putOff } from './stageReplies'

const square = (half: number) => [
  { x: -half, z: -half },
  { x: half, z: -half },
  { x: half, z: half },
  { x: -half, z: half }
]
const stage: Stage = {
  floor: { bounds: [square(4)], objects: [], circles: [] },
  start: { x: 0, z: 0, yaw: 0 },
  things: [
    {
      id: 'kettle',
      label: 'Kettle',
      words: ['tea'],
      at: [2, 1, -2],
      use: { on: 'Boil the kettle', off: 'Take it off', line: 'Tea it is.' }
    }
  ],
  seats: []
}
const visitor = { viewer: { x: 0, z: 2.4 }, look: Math.PI }
const run = (seconds: number) => {
  for (let t = 0; t < seconds; t += 0.05) director.tick(0.05, visitor)
}

let events: StageEvent[] = []
let unhear = () => {}
test('"stop everything" is a stop and nothing else, also where a kettle is on', () => {
  expect(asksToStop('Stop everything!')).toBe(true)
  direct({ do: 'use', what: 'kettle', on: true })
  run(8)
  expect(director.using).toEqual(['kettle'])
  expect(asksToStop('Stop everything!')).toBe(true)
  // A kettle that is taken off is something to do.
  for (const text of ['Take the kettle off', 'Stop, and come here', 'Stop. Is the tea ready?'])
    expect(asksToStop(text), text).toBe(false)
})

beforeEach(() => {
  events = []
  unhear = onStageEvent((event) => events.push(event))
  enterStage(stage)
  setStageStatus({ ready: true })
})
afterEach(() => {
  unhear()
  leaveStage()
  aimAt(undefined)
})

test('in danger, “stop everything” stops the avatar and sends it nowhere', () => {
  direct({ do: 'use', what: 'kettle', on: true })
  run(8)
  expect(takeOrders('I can’t go on. Stop everything.', 'Maya', true)?.actions).toEqual([{ do: 'stop' }])
  run(8)
  expect(director.using).toEqual(['kettle'])
  expect(takeOrders('Stop everything!')?.actions).toEqual([{ do: 'stop' }, { do: 'use', what: 'kettle', on: false }])
  run(8)
  expect(director.using).toEqual([])
})

test('“stop everything” before the avatar is there puts the kettle out once it is', () => {
  const [kettle] = stage.things
  enterStage({ ...stage, things: [{ ...kettle, use: { ...kettle.use!, running: true } }] })
  setStageStatus({ ready: false })
  awaitAvatar(true)
  expect(director.using).toEqual(['kettle'])
  const { actions } = takeOrders('Stop everything!')!
  expect(COMING).toContain(putOff(actions))
  // A stop alone is of no use later, and gets no words.
  expect(putOff(takeOrders('Stop!')!.actions)).toBeUndefined()
  takeOrders('Stop everything!')
  setStageStatus({ ready: true })
  begin()
  run(8)
  expect(director.using).toEqual([])
  awaitAvatar(false)
})

test('an order before a scene is drawn is refused, so the words stay in the conversation', () => {
  setStageStatus({ ready: false })
  expect(direct({ do: 'follow' })).toBe(false)
  expect(takeOrders('Follow me')).toBeUndefined()
  expect(director.busy).toBe(false)
})

test('an order is taken out of a sentence, and the rest is left for the reply', () => {
  const heard = takeOrders('Maya, come closer and tell me about bread.', 'Maya')
  expect(heard?.actions).toEqual([{ do: 'closer' }])
  expect(heard?.question).toMatch(/tell me about bread/i)
  run(0.2)
  expect(director.busy).toBe(true)
})

test('talk alone moves nobody, and the avatar turns to whoever is talking', () => {
  const attend = vi.spyOn(director, 'attend')
  expect(takeOrders('Do you follow the news?')).toBeUndefined()
  expect(attend).toHaveBeenCalledOnce()
  expect(director.busy).toBe(false)
  attend.mockRestore()
})

test('the avatar grows and shrinks in steps, within limits, and can go back to life size', () => {
  const sizes = (size: 'bigger' | 'smaller' | 'life', times = 1) => {
    for (let i = 0; i < times; i++) direct({ do: 'size', size })
    return StageState.get().size
  }
  expect(sizes('life')).toBe(1)
  expect(sizes('bigger')).toBe(1.2)
  expect(sizes('bigger', 9)).toBe(1.6)
  expect(sizes('smaller', 20)).toBe(0.5)
  expect(sizes('life')).toBe(1)
})

test('says so when it can grow or shrink no further', () => {
  const refusals = () => events.splice(0).flatMap((event) => (event.type === 'refused' ? [event.trouble] : []))
  const ask = (size: 'bigger' | 'smaller' | 'life') => {
    direct({ do: 'size', size })
    return refusals()
  }
  expect(ask('life')).toEqual(['already'])
  expect([ask('bigger'), ask('bigger'), ask('bigger')]).toEqual([[], [], []])
  expect(ask('bigger')).toEqual(['largest'])
  while (StageState.get().size > 0.5) expect(ask('smaller')).toEqual([])
  expect(ask('smaller')).toEqual(['smallest'])

  // Under a low ceiling: the scene measures it once a size has been asked for.
  ask('life')
  Object.assign(sight, { life: 0.98, size: 0.98 })
  ask('bigger')
  expect(fitUnder(1.139)).toBe(1.13)
  expect(refusals()).toEqual([])
  sight.size = 0.98 * 1.13
  ask('bigger')
  expect([fitUnder(1.139), StageState.get().size]).toEqual([1.13, 1.13])
  expect(refusals()).toEqual(['largest'])
  // Another avatar that does not fit has asked for nothing.
  expect(fitUnder(1.05)).toBe(1.05)
  expect(refusals()).toEqual([])
  Object.assign(sight, { life: 1, size: 1 })
  ask('life')
})

test('an unchanged status is not published, because it is offered every frame', () => {
  const before = StageState.get()
  setStageStatus({ text: before.text, busy: before.busy, using: before.using })
  expect(StageState.get()).toBe(before)
  setStageStatus({ text: 'Walking' })
  expect(StageState.get()).not.toBe(before)
})

test('things are started on the way through a scene and forgotten in the next one', () => {
  direct({ do: 'use', what: 'kettle', on: true })
  run(12)
  expect(events).toContainEqual({ type: 'say', line: 'Tea it is.' })
  expect(director.using).toEqual(['kettle'])
  direct({ do: 'size', size: 'bigger' })
  enterStage(stage)
  expect(director.using).toEqual([])
  expect(StageState.get()).toMatchObject({ ready: true, size: 1.2, busy: false, using: [] })
  direct({ do: 'size', size: 'life' })
})

test('an order that comes before the avatar is carried out when it is there', () => {
  setStageStatus({ ready: false })
  expect(takeOrders('Put the kettle on')).toBeUndefined()
  awaitAvatar(true)
  expect(takeOrders('Come closer')?.actions).toEqual([{ do: 'closer' }])
  // The last one counts, and what is no order changes nothing.
  expect(takeOrders('Put the kettle on')?.actions).toEqual([{ do: 'use', what: 'kettle', on: true }])
  expect(takeOrders('Do you like tea?')).toBeUndefined()
  expect(begin()).toBe(false)
  // It enters the stage when it is there.
  enterStage(stage)
  setStageStatus({ ready: true })
  events = []
  expect(begin()).toBe(true)
  run(12)
  expect(director.using).toEqual(['kettle'])
  expect(events).not.toContainEqual({ type: 'perform', move: 'wave' })

  // A stop takes it back, and so does leaving. Then the avatar waves, as it does to anybody.
  for (const change of [() => takeOrders('Never mind, stop'), leaveStage]) {
    enterStage(stage)
    setStageStatus({ ready: false })
    takeOrders('Follow me')
    change()
    setStageStatus({ ready: true })
    events = []
    begin()
    expect(events[0]).toEqual({ type: 'perform', move: 'wave' })
  }

  // What was asked for in the last moment goes before both.
  setStageStatus({ ready: false })
  takeOrders('Follow me')
  setStageStatus({ ready: true })
  takeOrders('Put the kettle on')
  begin()
  expect(director.walker.mode).not.toBe('Follow')
  awaitAvatar(false)
})

test('in the visitor’s own room an order waits for a place, and is forgotten with it', () => {
  awaitAvatar(true)
  setStageStatus({ ready: false })
  setRealRoom({ state: 'placing' })
  expect(takeOrders('Follow me')?.actions).toEqual([{ do: 'follow' }])
  setStageStatus({ ready: true })
  begin()
  expect(director.walker.mode).not.toBe('Follow')
  leaveRealRoom()
  awaitAvatar(false)
})

test('leaving a scene forgets the floor a headset saw', () => {
  setSensedFloor({ bounds: [square(1)], objects: [], circles: [] })
  expect(sensedFloor()?.bounds).toHaveLength(1)
  leaveStage()
  expect(sensedFloor()).toBeUndefined()
  expect(StageState.get().ready).toBe(false)
})

test('a listener that has let go hears nothing more', () => {
  unhear()
  direct({ do: 'perform', move: 'wave' })
  expect(events).toEqual([])
})

test('counts the visits, and what is on as one begins', () => {
  const { visit } = StageState.get()
  setStageStatus({ using: ['kettle'] })
  expect(StageState.get().visit).toBe(visit)
  enterStage(stage)
  expect(StageState.get()).toMatchObject({ visit: visit + 1, using: [] })
  leaveStage()
  expect(StageState.get().visit).toBe(visit + 1)
  const [kettle] = stage.things
  enterStage({ ...stage, things: [{ ...kettle, use: { ...kettle.use!, running: true } }] })
  expect(StageState.get()).toMatchObject({ visit: visit + 2, using: ['kettle'] })
})

test('the last floor point pointed at is kept until it is taken back', () => {
  aimAt({ x: 1, z: -1 })
  expect(aimed()).toEqual({ x: 1, z: -1 })
  aimAt(undefined)
  expect(aimed()).toBeUndefined()
})

test('a point in the visitor’s own room means nothing in the next scene', () => {
  aimAt({ x: 1, z: -1 })
  enterStage(director.stage)
  expect(aimed()).toEqual({ x: 1, z: -1 })
  enterStage({ ...director.stage })
  expect(aimed()).toBeUndefined()
})

test('the welcome wave never earns a Studio story step or a project credit', () => {
  begin()
  run(5)
  expect(events).toContainEqual({ type: 'perform', move: 'wave' })
  expect(events.filter((e) => e.type === 'done')).toEqual([])
  direct({ do: 'perform', move: 'wave' })
  run(5)
  expect(events.filter((e) => e.type === 'done')).toEqual([{ type: 'done', action: { do: 'perform', move: 'wave' } }])
})
