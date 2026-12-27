import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  TouchDrive,
  director,
  enterStage,
  onStageEvent,
  sceneFor,
  SCENES,
  fieldScene,
  hasJourney
} from '@ci-avatar/core'
import { distance, free, type Area } from '@ci-avatar/engine/walk'
import { leaveStage, setStageStatus } from '../../../../packages/core/src/services/stage'
import { guestMotion } from '../../../../packages/core/src/components/scene/environment/live/guestMotion'
import { companionWalk } from '../../../../packages/core/src/components/scene/environment/live/performance'
import { guestFloor, residentWalk } from '../../../../packages/core/src/components/scene/environment/live/manualWalk'
import { greet, inspect, meetingSpot } from './activities'

vi.mock('../../../../packages/core/src/components/scene/avatar/AvatarModel', () => ({
  AvatarModel: () => null
}))

const kitchen = sceneFor('kitchen').stage
beforeEach(() => {
  enterStage(kitchen)
  setStageStatus({ ready: true })
})
afterEach(leaveStage)

it('releases the invited listener on a canceled prop visit and a new manual order', () => {
  const drive = new TouchDrive({ since: 0, firstAt: { x: -1, z: 0 }, listeningTo: { x: 1, z: 0 } })
  const item = kitchen.things.find((t) => t.id === 'herbs')!
  const earned = vi.fn()
  inspect(drive, item, 3, earned)
  expect(drive.cast.demonstration).toEqual({ listener: 3, stand: item.stand })
  drive.stop()
  expect(drive.cast.demonstration).toBeUndefined()
  inspect(drive, item, 1, earned)
  expect(drive.cast.demonstration?.listener).toBe(1)
  drive.go(kitchen.start)
  expect(drive.cast.demonstration).toBeUndefined()
  expect(earned).not.toHaveBeenCalled()
})

it('waits for the partner to wave before replying and drops a pending reply on stop', () => {
  const event = vi.fn()
  const off = onStageEvent(event)
  try {
    const drive = new TouchDrive({ since: 0, listeningTo: { x: 1.1, z: 0 } })
    drive.role = 1
    drive.take()
    const reply = () => greet(drive, 0, false, kitchen.floor, vi.fn())
    const waves = () => event.mock.calls.filter(([e]) => e.type === 'perform' && e.move === 'wave')
    reply()
    expect(waves()).toHaveLength(0)
    drive.stop()
    for (let i = 0; i < 100; i++) drive.tick(1 / 60)
    expect(waves()).toHaveLength(0)
    reply()
    for (let i = 0; i < 20; i++) drive.tick(1 / 60)
    expect(waves()).toHaveLength(0)
    for (let i = 0; i < 100; i++) drive.tick(1 / 60)
    expect(waves()).toHaveLength(1)
  } finally {
    off()
  }
})

it('follows the other speaker while they move, then releases attention', () => {
  const drive = new TouchDrive({ since: 0, listeningTo: { x: 1.2, z: 0 } })
  drive.take()
  greet(drive, 1, false, kitchen.floor, vi.fn())
  drive.cast.listeningTo = { x: 0.92, z: 0.45 }
  for (let i = 0; i < 40; i++) drive.tick(1 / 60)
  expect(drive.focus?.x).toBeCloseTo(0.92, 2)
  expect(drive.focus?.z).toBeCloseTo(0.45, 2)
  expect(director.position).toMatchObject({ x: kitchen.start.x, z: kitchen.start.z })
  for (let i = 0; i < 200; i++) drive.tick(1 / 60)
  expect(drive.focus).toBeUndefined()
})

it('chooses a reachable side of the counter and keeps a bystander clear', () => {
  const box = (left: number, right: number, top: number, base: number) => [
    { x: left, z: top },
    { x: right, z: top },
    { x: right, z: base },
    { x: left, z: base }
  ]
  const area: Area = { bounds: [box(-4, 4, -3, 3)], objects: [box(-1.65, -1.59, -3, 3)], circles: [] }
  const start = { x: -3, z: 0 }
  const point = meetingSpot(start, { x: 0, z: 0 }, area)
  expect(point).toBeUndefined()
  const clear = { ...area, objects: [] }
  const listener = { x: 0, z: 0 }
  const waiting = { x: -1.12, z: 0 }
  const mark = meetingSpot(start, listener, clear, [waiting])
  expect(mark).toBeDefined()
  expect(free(mark!, { ...clear, circles: [{ ...waiting, radius: 0.38 }] })).toBe(true)
})

it.each(SCENES.filter(hasJourney))('lets a guest and partner meet outside the service aisle in $id', ({ id }) => {
  const { stage } = fieldScene(id)
  enterStage(stage)
  const desk = stage.things.find((t) => t.id === 'guest')!
  const walk = residentWalk(guestFloor(stage.floor, desk.at))
  const partner = companionWalk(stage.floor, stage.start, 1)!
  const home = guestMotion(desk.at, id)(0, stage.start, undefined, false, false).mark
  const listener = partner(stage.start, 0)
  const drive = new TouchDrive({ since: 0, listeningTo: listener, guestAt: home })
  drive.role = 2
  const done = vi.fn()
  greet(drive, 1, true, stage.floor, done)
  expect(drive.cast.waiting).toEqual({ speaker: 2, listener: 1 })
  let nearest = Infinity
  for (let i = 0; i < 1200 && !done.mock.calls.length; i++) {
    const point = walk(home, 1 / 30, drive.manual, stage.start, [listener])
    drive.cast.guestAt = point
    nearest = Math.min(nearest, distance(point, listener), distance(point, stage.start))
    drive.tick(1 / 30)
  }
  expect(done.mock.calls).toEqual([[true]])
  expect(nearest).toBeGreaterThan(0.6)
  expect(drive.peer).toBe(listener)
  expect(drive.cast.signals?.[2]?.kind).toBe('wave')
  expect(drive.cast.signals?.[1]?.kind).toBe('nod')
  drive.release()
  expect(drive.cast.waiting).toBeUndefined()
})

it('lets an equipment user withdraw their hand before looking up at a listener', () => {
  const drive = new TouchDrive({ since: 0, listeningTo: { x: 1.4, z: 0 } })
  const target: [number, number, number] = [1.4, 0.96, -0.43]
  drive.role = 1
  drive.take()
  drive.signal(1, 'use', target, 0, 0, 1850)
  for (let i = 0; i < 100; i++) drive.tick(1 / 60)
  expect(drive.cast.signals?.[1]?.at).toEqual(target)
  for (let i = 0; i < 49; i++) drive.tick(1 / 60)
  expect(drive.cast.signals?.[1]?.at[1]).toBeCloseTo(1.48, 2)
  expect(target).toEqual([1.4, 0.96, -0.43])
})
