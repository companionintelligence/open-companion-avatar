import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import {
  TouchDrive,
  director,
  enterStage,
  sceneFor,
  fieldScene,
  nextAct,
  hasJourney,
  SCENES,
  onStageEvent
} from '@ci-avatar/core'
import { aimed, leaveStage, setStageStatus } from '../../../../packages/core/src/services/stage'
import { taskProp } from './storyProgress'
import { inspect, destination, greet } from './activities'
import { encounters, fieldEncounters } from './encounters'

vi.mock('../../../../packages/core/src/components/scene/avatar/AvatarModel', () => ({
  AvatarModel: () => null
}))

const kitchen = sceneFor('kitchen')
beforeEach(() => {
  enterStage(kitchen.stage)
  setStageStatus({ ready: true })
})
afterEach(leaveStage)

function frame(drive: TouchDrive) {
  director.tick(1 / 60, { viewer: { x: 0, z: 3 }, look: Math.PI, aim: aimed() })
  drive.tick(1 / 60)
}

const stages = [
  ...SCENES.map((location) => ({ location, story: encounters[location.id] })),
  ...SCENES.filter(hasJourney).map((home) => ({
    location: fieldScene(home.id),
    story: fieldEncounters[home.id]
  }))
]
it('plays every main stage and outing', () => {
  expect(SCENES).toHaveLength(21)
  expect(SCENES.filter(hasJourney)).toHaveLength(21)
  expect(stages).toHaveLength(42)
})
it.each(stages)('earns both endings in $location.label via real arrival and reach callbacks', ({ location, story }) => {
  for (const path of story.choices) {
    enterStage(location.stage)
    const drive = new TouchDrive()
    for (const step of [path.first, path.then]) {
      const earned = vi.fn()
      drive.take()
      drive.stop()
      inspect(drive, destination(step.prop)!, undefined, earned, step.activate)
      expect(earned).not.toHaveBeenCalled()
      for (let i = 0; i < 2400 && !earned.mock.calls.length; i++) frame(drive)
      expect(earned.mock.calls, step.label).toEqual([[true]])
      if (step.activate) expect(director.using).toContain(step.prop)
    }
    drive.release()
  }
})

it.each(stages)('physically completes each follow-up at $location.label', ({ location }) => {
  const away = location.stage.things.some((t) => t.id === 'guest')
  const continuation = nextAct(location.id, away)
  const [a, b] = continuation.options
  expect(a.first).not.toEqual(b.first)
  expect(a.result).not.toEqual(b.result)
  for (const job of continuation.options) {
    expect(job.result.length).toBeLessThanOrEqual(145)
    enterStage(location.stage)
    const drive = new TouchDrive()
    for (const task of [job.first, job.last]) {
      const earned = vi.fn()
      drive.take()
      drive.stop()
      const id = taskProp(task)
      const item = destination(id)
      expect(item?.stand, task).toBeDefined()
      inspect(drive, item!, undefined, earned, task.startsWith('start-') ? true : undefined)
      expect(earned).not.toHaveBeenCalled()
      for (let i = 0; i < 2400 && !earned.mock.calls.length; i++) frame(drive)
      expect(earned.mock.calls, task).toEqual([[true]])
      if (task.startsWith('start-')) expect(director.using).toContain(id)
    }
    drive.release()
  }
})

it('cancels a pending clue and prevents a late arrival from crediting a different actor', () => {
  const drive = new TouchDrive()
  const earned = vi.fn()
  inspect(drive, destination('herbs')!, undefined, earned)
  frame(drive)
  drive.stop()
  drive.release()
  drive.role = 1
  drive.take()
  for (let i = 0; i < 120; i++) frame(drive)
  expect(earned).not.toHaveBeenCalled()
})

it.each([1, 2, 3] as const)('lets supporting actor %i reach for equipment, cancel and switch it on once', (role) => {
  const item = destination('radio')!
  const drive = new TouchDrive({
    since: 0,
    listeningTo: item.stand,
    firstAt: item.stand,
    guestAt: item.stand
  })
  drive.role = role
  const done = vi.fn()
  const event = vi.fn()
  const off = onStageEvent(event)
  try {
    const reach = () => {
      inspect(drive, item, 0, done, true)
      drive.manual!.target = undefined
      for (let i = 0; i < 20; i++) frame(drive)
      expect(drive.cast.signals?.[role]?.kind).toBe('use')
      expect(drive.cast.signals?.[0]?.kind).toBe('nod')
      expect(director.using).toEqual([])
    }
    reach()
    drive.stop()
    for (let i = 0; i < 90; i++) frame(drive)
    expect(done).not.toHaveBeenCalled()
    reach()
    for (let i = 0; i < 90; i++) frame(drive)
    expect(done.mock.calls).toEqual([[true]])
    expect(event).toHaveBeenCalledWith({ type: 'done', action: { do: 'use', what: 'radio', on: true } })
    expect(director.using).toEqual(['radio'])
    expect(director.operateAt('radio', true, item.stand!)).toBe(false)
    expect(director.operateAt('radio', false, kitchen.stage.start)).toBe(false)
  } finally {
    off()
  }
})

it('keeps the receiver locked without delivery and rejects a remote switch', () => {
  enterStage(sceneFor('aurora-post').stage)
  expect(director.operateAt('receiver', true, destination('receiver')!.stand!)).toBe(false)
  expect(director.operateAt('searchlight', true, director.position)).toBe(false)
})

it('waits to greet, faces the other actor, and drops the cue when the story takes over', () => {
  const drive = new TouchDrive({ since: 0, listeningTo: { x: 1.7, z: 0 } })
  const done = vi.fn()
  greet(drive, 1, true, kitchen.stage.floor, done)
  expect(drive.focus).toBeUndefined()
  for (let i = 0; i < 360 && !done.mock.calls.length; i++) frame(drive)
  expect(done).toHaveBeenCalledWith(true)
  expect(drive.focus).toEqual(drive.position(1))
  expect(drive.peer).toBe(drive.position(1))
  expect(drive.cast.signals?.[0]?.kind).toBe('wave')
  expect(drive.cast.signals?.[1]?.kind).toBe('nod')
  drive.release()
  expect(drive.peer).toBeUndefined()
  expect(drive.cast.signals).toBeUndefined()
})
