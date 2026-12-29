import { Matrix4 } from 'three'
import { describe, expect, test } from 'vitest'
import { hear } from './commands'
import { Director, emptyStage, type Seat, type StageEvent } from './director'
import { free } from './navigation'
import { Room, pointsToSeat, seatAt, seatsIn } from './room'

const visitor = { x: 0, z: 2 }
const pose = { views: [], transform: { position: visitor } } as unknown as XRViewerPose
const space = {} as XRReferenceSpace
const plane = (name: string, x: number, y: number, w = 0.34) => ({
  semanticLabel: name,
  planeSpace: { x, y, visible: true },
  orientation: 'horizontal',
  polygon: [
    [-w, -w],
    [-w, w],
    [w, w],
    [w, -w]
  ].map(([x, z]) => ({ x, y: 0, z }))
})
const simulate = () => {
  const floor = plane('floor', 0, 0, 4)
  const left = plane('chair', -1.7, 0.45)
  const right = plane('chair', 1.7, 0.45)
  const room = new Room()
  let now = 0
  const scan = (planes: (typeof left)[], meshes: unknown[] = []) => {
    const frame = {
      session: {},
      detectedPlanes: new Set(planes),
      detectedMeshes: new Set(meshes),
      getPose: ({ x, y, visible }: typeof left.planeSpace) =>
        visible ? { transform: { matrix: new Matrix4().makeTranslation(x, y, 0).elements } } : null
    } as unknown as XRFrame
    room.update(frame, space, pose, now)
    now += 260
    return seatsIn(room.surfaces, 0, room.area, visitor)
  }
  return { room, floor, left, right, scan }
}

describe('session-local furniture', () => {
  test('keeps identity through a reorder, pose loss, movement and same-count shape edits', () => {
    const { room, left, right, floor, scan } = simulate()
    const [a, b] = scan([floor, left, right])
    expect(a.id).not.toBe(b.id)
    const [other, same] = scan([floor, right, left])
    expect([other.id, same.id]).toEqual([b.id, a.id])
    left.planeSpace.visible = false
    expect(scan([floor, left, right]).map((s) => s.id)).toEqual([b.id])
    left.planeSpace.visible = true
    left.planeSpace.x = -0.6
    left.polygon = left.polygon.map((p) => ({ ...p, z: p.z + 0.28 }))
    const [returned] = scan([floor, left])
    expect(returned.id).toEqual(a.id)
    expect(returned.x).toBeCloseTo(-0.6, 0)
    expect(returned.z).toBeGreaterThan(0.1)
    expect(free({ x: -1.7, z: 0 }, room.area)).toBe(true)
    expect(scan([])).toEqual([])
    expect(free({ x: -0.6, z: 0.28 }, room.area)).toBe(false)
    expect(scan([floor])).toEqual([])
    expect(free({ x: -0.6, z: 0.28 }, room.area)).toBe(true)
    expect(scan([floor, plane('chair', -0.6, 0.45)])[0].id).not.toBe(a.id)
    expect(simulate().scan([floor, left])[0].id).not.toBe(a.id)
  })

  test('accepts a measured mesh seat only from a flat labeled patch, with no duplicate over a plane', () => {
    const { floor, left, scan } = simulate()
    const mesh = {
      semanticLabel: 'chair',
      meshSpace: left.planeSpace,
      vertices: new Float32Array(left.polygon.flatMap(({ x, y, z }) => [x, y, z])),
      indices: new Uint32Array([0, 1, 2, 2, 3, 0])
    }
    const [seat] = scan([floor], [mesh])
    expect(seat.height).toBeCloseTo(0.45)
    expect(scan([floor, left], [mesh])).toHaveLength(1)
    expect(scan([floor], [{ ...mesh, semanticLabel: 'table' }])).toHaveLength(0)
    mesh.vertices[1] += 1
    mesh.vertices[10] += 1
    expect(scan([floor], [mesh])).toHaveLength(0)
  })

  test('a visitor can circle a seated avatar without moving the seat', () => {
    const { floor, left, scan, room } = simulate()
    const seats = scan([floor, left])
    const [held] = seatsIn(room.surfaces, 0, room.area, { x: -3, z: -2 }, seats)
    expect(held).toEqual(seats[0])
    expect(seatAt({ x: -1.7, z: 0, surface: 'occluder' }, room.surfaces, seats)).toBeUndefined()
  })

  test('a new obstacle at the feet invalidates the original dock', () => {
    const { floor, left, scan, room } = simulate()
    const [seat] = scan([floor, left])
    const blocked = {
      x: seat.x + Math.sin(seat.yaw) * 0.45,
      z: seat.z + Math.cos(seat.yaw) * 0.45,
      radius: 0.2
    }
    const area = { ...room.area, circles: [blocked] }
    const [next] = seatsIn(room.surfaces, 0, area, visitor, [seat])
    expect(next?.yaw).not.toEqual(seat.yaw)
  })

  test('ambiguous overlapping chair projections never pick by array order', () => {
    const { floor, left, scan, room } = simulate()
    const seats = scan([floor, left, plane('chair', -1.7, 0.45)])
    const hit = { x: -1.7, z: 0, surface: room.surfaces[1].id }
    expect(pointsToSeat(hit, room.surfaces)).toBe(true)
    expect(pointsToSeat({ surface: room.surfaces[0].id }, room.surfaces)).toBe(false)
    expect(seatAt(hit, room.surfaces, seats)).toBeUndefined()
  })
})

const scene = () => {
  const { room, left, right, floor, scan } = simulate()
  const seats = scan([floor, left, right])
  const events: StageEvent[] = []
  const director = new Director(
    { ...emptyStage, start: { x: 0, z: -2, yaw: 0 }, seats },
    { solid: true, onEvent: (event) => events.push(event) }
  )
  const tick = (aim?: { x: number; z: number; thing?: string }) =>
    director.tick(1 / 60, { viewer: visitor, look: Math.PI, area: room.area, aim })
  tick()
  return { director, tick, seats, events }
}

describe('interacting with a measured seat', () => {
  test('asks for a point when two chairs have the same name, and respects the explicit point', () => {
    const { director, tick, seats, events } = scene()
    const words = () => hear('Sit on that chair', director.vocabulary()).actions
    director.order(words())
    tick()
    expect(events).toContainEqual(expect.objectContaining({ type: 'refused', trouble: 'whichSeat' }))
    tick({ ...seats[1], thing: seats[1].id })
    expect(words()).toEqual([{ do: 'sit', on: seats[1].id }])
    expect(hear('Sit there', director.vocabulary()).actions).toEqual(words())
    director.order(words())
    for (let i = 0; i < 900; i++) tick()
    expect(director.seat?.id).toBe(seats[1].id)
  })

  test('names alone cannot redirect a walk, and a vanished point cannot select the remaining chair', () => {
    const { director, seats, tick } = scene()
    const go = () => hear('Go to the chair', director.vocabulary()).actions
    expect(go()).toEqual([])
    tick({ ...seats[1], thing: seats[1].id })
    expect(go()).toEqual([{ do: 'go', to: seats[1].id }])
    director.stage = { ...director.stage, seats: [seats[0]] }
    expect(hear('Sit on that chair', director.vocabulary()).actions).toEqual([{ do: 'sit', choose: true }])
    expect(hear('Sit on the chair', director.vocabulary()).actions).toEqual([{ do: 'sit', on: seats[0].id }])
  })

  test('a lost chair cannot hold a floating posture', () => {
    const { director, tick, seats } = scene()
    director.order({ do: 'sit', on: seats[0].id })
    for (let i = 0; i < 800; i++) tick()
    expect(director.posture).toBe('seated')
    director.stage = { ...director.stage, seats: [] }
    for (let i = 0; i < 240; i++) tick()
    expect(director.posture).toBe('stand')
    expect(director.seat).toBeUndefined()
  })

  const updates: [string, (seat: Seat) => Seat[]][] = [
    ['replaced', (seat) => [{ ...seat, id: 'new' }]],
    ['moved', (seat) => [{ ...seat, x: seat.x + 0.4 }]],
    ['raised', (seat) => [{ ...seat, height: 0.58 }]],
    ['turned', (seat) => [{ ...seat, yaw: seat.yaw + 1.5 }]],
    ['unreachable', () => []]
  ]
  test.each(updates)('refuses a chair that is %s during the final approach', (_, update) => {
    const { director, tick, seats, events } = scene()
    director.order({ do: 'sit', on: seats[0].id })
    for (let i = 0; i < 600 && director.status !== 'Sitting down'; i++) tick()
    expect(director.status).toBe('Sitting down')
    director.stage = { ...director.stage, seats: update(seats[0]) }
    for (let i = 0; i < 480; i++) tick()
    expect(director.posture).toBe('stand')
    expect(events.map((event) => event.type)).toEqual(['refused'])
  })
})
