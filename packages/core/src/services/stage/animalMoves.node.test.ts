import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { distance, type Stage, type StageEvent } from '@ci-avatar/engine/walk'
import { bay07 } from '../../components/scene/environment/scenes/bay07'
import { animalPose } from './animalMoves'
import { commandsFor } from './stageCommands'
import {
  awaitAvatar,
  begin,
  direct,
  director,
  enterStage,
  leaveStage,
  onStageEvent,
  setStageStatus,
  StageState,
  takeOrders
} from './stageService'

const room: Stage = {
  floor: {
    bounds: [[{ x: -4, z: -4 }, { x: 4, z: -4 }, { x: 4, z: 4 }, { x: -4, z: 4 }]],
    objects: [],
    circles: []
  },
  start: { x: 0, z: 0, yaw: 0 },
  things: [],
  seats: []
}
const visitor = { viewer: { x: 0, z: 2.4 }, look: Math.PI }
const events: StageEvent[] = []
let unsubscribe: () => void
function tick(seconds: number) {
  let fastest = 0
  for (let i = 0; i < seconds * 20; i++) {
    director.tick(0.05, visitor)
    fastest = Math.max(fastest, director.walker.speed)
  }
  return fastest
}
const poses = () => events.flatMap(event => event.type === 'perform' ? [animalPose(StageState.get().animal!, event.move)] : [])

beforeEach(() => {
  enterStage(room, 'maine-coon')
  setStageStatus({ ready: true })
  events.length = 0
  unsubscribe = onStageEvent(event => events.push(event))
})
afterEach(() => {
  unsubscribe()
  awaitAvatar(false)
  leaveStage()
  setStageStatus({ animal: undefined })
})

describe('animal orders through the room director', () => {
  it('offers the same orders to the microphone and buttons, without human chair or hand controls', () => {
    const buttons = commandsFor(bay07.stage, StageState.get())
    expect(buttons.gestures.map(button => button.label)).toEqual(['Act cute', 'Sleep', 'Wake up', 'Walk', 'Run'])
    for (const button of buttons.gestures) {
      expect(takeOrders('Maine Coon, please ' + button.say + '!', 'Maine Coon'))
        .toEqual({ actions: button.actions, question: '' })
    }
    expect(buttons.walk.map(button => button.id)).toContain('follow')
    expect(buttons.walk.some(button => ['stand', 'sit', 'stroll'].includes(button.id))).toBe(false)
    expect(buttons.show.some(button => button.id.startsWith('show-'))).toBe(true)
    expect(buttons.show.some(button => /^(use|grab|place)-/.test(button.id))).toBe(false)
    expect(poses()).toEqual(['act-cute', 'sleep'])
  })

  it('starts a gallop, sleeps where the visitor interrupts, then wakes and walks at the normal pace', () => {
    const normal = director.walker.pace
    expect(takeOrders('Kitty, run around!')?.actions).toEqual([{ do: 'stroll', how: 'quickly' }])
    expect(tick(1.5)).toBeGreaterThan(1.24)
    const here = { ...director.position }
    expect(distance(here, room.start)).toBeGreaterThan(0.3)
    const sleep = commandsFor(room, StageState.get()).gestures.find(button => button.label === 'Sleep')!
    expect(direct(sleep.actions)).toBe(true)
    expect(poses()).toEqual(['sleep'])
    expect(tick(3)).toBe(0)
    expect(distance(director.position, here)).toBeLessThan(0.001)
    expect(takeOrders('Wake up, please.')?.actions).toEqual([{ do: 'stop' }])
    expect(events).toContainEqual({ type: 'still' })
    expect(director.walker.pace).toBe(normal)
    direct({ do: 'stroll' })
    const speed = tick(2)
    expect(speed).toBeGreaterThan(0.5)
    expect(speed).toBeLessThan(1.24)
    expect(takeOrders('Stop!')?.actions).toEqual([{ do: 'stop' }])
    expect(director.walker.speed).toBe(0)
    expect(tick(1)).toBe(0)
  })

  it('redirects a tap or a hand command to the in-place trick and a seat command to sleep', () => {
    direct({ do: 'perform', move: 'pose' })
    direct({ do: 'hand', way: 'five' })
    expect(poses()).toEqual(['act-cute', 'act-cute'])
    expect(tick(0.8)).toBe(0)
    direct({ do: 'stroll' })
    expect(tick(1.5)).toBeGreaterThan(0.5)
    direct({ do: 'sit' })
    expect(poses().at(-1)).toBe('sleep')
    expect(tick(1)).toBe(0)
    expect(director.posture).toBe('stand')
  })

  it('keeps questions and cancellation separate from animal-only commands', () => {
    expect(takeOrders('Why do cats sleep?')).toBeUndefined()
    expect(takeOrders('Can you tell me why cats run around?')).toBeUndefined()
    expect(takeOrders('Act cute', undefined, true)).toBeUndefined()
    expect(poses()).toEqual([])
    expect(tick(1)).toBe(0)
    enterStage(room)
    expect(takeOrders('Act cute')).toBeUndefined()
    expect(commandsFor(bay07.stage, StageState.get()).gestures.map(button => button.label)).toContain('Wave')
  })

  it('does not queue an animal trick after the animal stage has unmounted', () => {
    leaveStage()
    awaitAvatar(true)
    expect(takeOrders('Act cute')).toBeUndefined()
    enterStage(room)
    setStageStatus({ ready: true })
    expect(begin(false)).toBe(false)
    expect(poses()).toEqual([])
  })

  it('accepts a voice command while loading, but never replays it after a stop', () => {
    awaitAvatar(true)
    setStageStatus({ ready: false })
    expect(direct({ do: 'perform', move: 'pose' })).toBe(false)
    expect(takeOrders('Cat, sleep')?.actions).toEqual([{ do: 'perform', move: 'yawn' }])
    expect(poses()).toEqual([])
    setStageStatus({ ready: true })
    expect(begin(false)).toBe(true)
    expect(poses()).toEqual(['sleep'])
    setStageStatus({ ready: false })
    takeOrders('Run')
    takeOrders('Stop')
    setStageStatus({ ready: true })
    expect(begin(false)).toBe(false)
    expect(tick(1)).toBe(0)
  })
})

describe.each([
  ['labrador-retriever', 'Labrador Retriever', 'Wag tail', 'Eat', 'wag-tail', 'eat'],
  ['alpaca', 'Alpaca', 'Perk up', 'Chew', 'alert', 'idle-chew']
] as const)('%s commands', (animal, name, first, second, tapClip, otherClip) => {
  it('offers only its own tricks and dispatches the matching speech through the director', () => {
    enterStage(room, animal)
    const { gestures } = commandsFor(room, StageState.get())
    expect(gestures.map(choice => choice.label)).toEqual([first, second, 'Walk', 'Run'])
    for (const button of gestures) {
      expect(takeOrders(name + ', please ' + button.say + '!', name)?.actions).toEqual(button.actions)
    }
    expect(poses()).toEqual([tapClip, otherClip])
    expect(tick(1)).toBeGreaterThan(1.24)
    expect(takeOrders('Buddy, ' + first, 'Buddy')?.actions).toEqual(gestures[0].actions)
    expect(tick(1)).toBe(0)
    expect(poses().at(-1)).toBe(tapClip)
    expect(takeOrders('Why do you ' + first + '?')).toBeUndefined()
    expect(takeOrders('Act cute')).toBeUndefined()
  })

  it('does not play a loading-time command on a different animal', () => {
    enterStage(room, animal)
    awaitAvatar(true)
    setStageStatus({ ready: false })
    expect(takeOrders(second)?.actions).toHaveLength(1)
    enterStage(room, 'maine-coon')
    setStageStatus({ ready: true })
    expect(begin(false)).toBe(false)
    expect(poses()).toEqual([])
  })
})
