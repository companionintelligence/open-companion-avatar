import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Stage, StageEvent } from '@ci-avatar/engine/walk'
import { SCENES } from '../../components/scene/environment/scenes'
import { createSceneInteraction, type SceneObservation } from './sceneInteraction'
import { aimAt, director, enterStage, leaveStage, onStageEvent, setSensedFloor, setStageStatus } from './stageService'
import { setRealRoom } from './realRoom'

const table = {
  label: 'Console',
  words: ['desk'],
  at: [0, 1, 1] as [number, number, number],
  stand: { x: 0, z: 0 }
}
const stage: Stage = {
  floor: { bounds: [], objects: [], circles: [] },
  start: { x: 0, z: 0, yaw: 0 },
  seats: [],
  things: [
    {
      id: 'tape',
      label: 'Tape',
      words: ['reel'],
      at: [0, 1, 1],
      portable: { home: 'desk' }
    },
    { id: 'desk', label: 'Desk', words: ['desk'], at: [0, 1, 1], slot: table },
    {
      id: 'player',
      label: 'Player',
      words: ['player'],
      at: [1, 1, 1],
      use: { on: 'Play', off: 'Pause', line: 'An old tape.' }
    }
  ]
}
const ask = ({ visit, revision }: SceneObservation, command: string) => ({
  visit,
  revision,
  command
})
const session = () => createSceneInteraction(() => 'museum')

beforeEach(() => {
  enterStage(stage)
  setStageStatus({ ready: true })
})
afterEach(() => {
  vi.restoreAllMocks()
  aimAt(undefined)
  setRealRoom({ state: 'off' })
  leaveStage()
})

test('a point is a reference, never coordinates, and accepting a request consumes it before the next tick', () => {
  const api = session()
  const order = vi.spyOn(director, 'order')
  const start = api.observe()
  expect(api.observe()).toEqual(start)
  aimAt({ thing: 'tape', x: 23.416, z: 3.07 })
  const next = api.observe()
  expect(next.objects[0]).toMatchObject({ pointed: true, at: 'desk' })
  expect(JSON.stringify(next)).not.toContain('23.416')
  expect(api.request(ask(start, 'grab-tape')).status).toBe('stale')
  expect(api.request(ask(next, 'grab-tape')).status).toBe('accepted')
  expect(order).toHaveBeenCalledWith([{ do: 'fetch', what: 'tape' }])
  expect(api.request(ask(next, 'grab-tape')).status).toBe('stale')
  expect(order).toHaveBeenCalledTimes(1)
})

test('binding to the current visit prevents a late request toggling an exhibit back off', () => {
  const api = session()
  const start = api.observe()
  expect(start.commands).toContain('use-player')
  setStageStatus({ using: ['player'] })
  expect(api.request(ask(start, 'use-player')).status).toBe('stale')
  const updated = api.observe()
  expect(updated.objects[2].active).toBe(true)
  enterStage(stage)
  expect(api.request(ask(updated, 'show-player')).status).toBe('stale')
})

test('only supported places can receive a held item and no other use is offered', () => {
  setStageStatus({ carrying: 'tape' })
  const api = session()
  const view = api.observe()
  expect(view.commands).toContain('place-desk')
  expect(view.commands).not.toContain('use-player')
  expect(api.request(ask(view, 'place-player')).status).toBe('unavailable')
  const order = vi.spyOn(director, 'order')
  expect(api.request(ask(view, 'place-desk')).status).toBe('accepted')
  expect(order).toHaveBeenCalledWith([{ do: 'fetch', what: 'tape', to: 'desk' }])
})

test('an unavailable scene exposes no targets, even for forged, duplicate or busy requests', () => {
  const api = session()
  const initial = api.observe()
  expect(api.request({ ...ask(initial, 'show-tape'), url: 'https://example.org' }).status).toBe('invalid')
  expect(api.request({ command: 'stop' }).status).toBe('invalid')
  expect(api.request(ask(initial, 'tour')).status).toBe('unavailable')
  initial.commands.push('grab-player')
  expect(api.request(ask(initial, 'grab-player')).status).toBe('unavailable')
  setStageStatus({ busy: true })
  expect(api.observe().commands).toEqual(['stop'])
  enterStage({ ...stage, things: [...stage.things, stage.things[0]] })
  expect(api.observe().commands).toEqual(['stop'])
  leaveStage()
  expect(api.observe().commands).toEqual([])
  expect(api.request(ask(initial, 'stop')).status).toBe('unavailable')
})

test('sensed and lost rooms are redacted, with stop available even against an old revision', () => {
  const api = session()
  const initial = api.observe()
  setSensedFloor(stage.floor)
  expect(api.observe()).toMatchObject({
    sceneId: 'real-room',
    objects: [],
    commands: ['stop']
  })
  setSensedFloor(undefined)
  setRealRoom({ state: 'lost', hint: 'Private', stage })
  const lost = api.observe()
  expect(lost).toMatchObject({
    tracking: 'lost',
    objects: [],
    commands: ['stop']
  })
  expect(JSON.stringify(lost)).not.toContain('Private')
  expect(api.request(ask(lost, 'grab-tape')).status).toBe('unavailable')
  expect(api.request(ask(initial, 'stop')).status).toBe('accepted')
})

test('the 1960s tape drive changes only when June reaches it and reports completion', () => {
  const museum = SCENES.find(({ id }) => id === 'museum-1960s')!
  enterStage(museum.stage)
  const api = createSceneInteraction(() => museum.id)
  const tape = museum.stage.things.find(({ id }) => id === 'tape')!
  aimAt({ thing: tape.id, x: tape.at[0], z: tape.at[2] })
  const start = api.observe()
  expect(start.objects.find(({ pointed }) => pointed)).toMatchObject({ id: 'tape', active: false })
  const events: StageEvent[] = []
  const off = onStageEvent(event => events.push(event))
  try {
    expect(api.request(ask(start, 'use-tape')).status).toBe('accepted')
    expect(director.using).not.toContain('tape')
    for (let i = 0; i < 400; i++) director.tick(0.05, { viewer: { x: 0, z: 2.4 }, look: Math.PI })
    expect(director.using).toContain('tape')
    expect(events.filter(event => event.type === 'done' && event.action.do === 'use')).toEqual([
      { type: 'done', action: { do: 'use', what: 'tape', on: true } }
    ])
    expect(api.request(ask(start, 'use-tape')).status).toBe('stale')
  } finally {
    off()
  }
})
