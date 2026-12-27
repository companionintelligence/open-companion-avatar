import { studioMarks } from './encounters'
import { direct, director, type TouchDrive, type TouchRole } from '@ci-avatar/core'
import {
  distance,
  free,
  nearestFree,
  waysFrom,
  type Area,
  type Point,
  type Thing,
  type Vec3
} from '@ci-avatar/engine/walk'

type Done = (success: boolean) => void

/** A conversation has a standing distance. Approach from the near side of
 * the other actor, keeping the far side of a desk or handrail out of the route. */
export function meetingSpot(from: Point, other: Point, floor: Area, bystanders: Point[] = []) {
  const gap = distance(from, other)
  const direction = Math.atan2(from.x - other.x, from.z - other.z)
  const radius = Math.min(1.12, Math.max(0.94, gap))
  // Guests can start behind a counter on a private aisle. Their own walker
  // knows the aisle. For a public starting point, reject unreachable marks.
  const paths = free(from, floor) ? waysFrom(from, floor) : undefined
  return nearestFree(
    {
      x: other.x + Math.sin(direction) * radius,
      z: other.z + Math.cos(direction) * radius
    },
    floor,
    1.28,
    (at) => {
      const separation = distance(at, other)
      return (
        separation >= 0.88 &&
        separation < 1.8 &&
        bystanders.every((person) => distance(person, at) >= 0.72) &&
        (!paths || paths(at).length > 0)
      )
    }
  )
}

const eyes = (p: Point): Vec3 => [p.x, 1.48, p.z]

export function greet(drive: TouchDrive, other: TouchRole, meet: boolean, floor: Area, done: Done) {
  const self = drive.role
  const here = drive.position(self)
  const there = drive.position(other)
  if (!here || !there || self === other) return done(false)
  const exchange = (reached: boolean) => {
    const a = drive.position(self)
    const b = drive.position(other)
    if (!a || !b || !reached || (meet && (distance(a, b) > 1.9 || distance(a, b) < 0.64))) {
      drive.cast.waiting = undefined
      return done(false)
    }
    drive.peerRole = other
    // A distant wave takes longer to notice than a greeting at arm's length.
    const pause = (meet ? 470 : 620) + Math.min(distance(a, b), 4) * 80
    drive.signal(self, 'wave', eyes(b), 0, other)
    drive.signal(other, meet ? 'nod' : 'wave', eyes(a), pause, self)
    done(true)
  }
  if (!meet) return exchange(true)
  const others = ([0, 1, 2, 3] as const).flatMap((id) => {
    const actor = drive.position(id)
    return id !== self && id !== other && actor ? [actor] : []
  })
  const spot = meetingSpot(here, there, floor, others)
  if (!spot) return done(false)
  drive.go(spot, exchange)
  drive.cast.waiting = { listener: other, speaker: self }
}

/** The studio is an empty rehearsal floor. Its two marks are metres from centre. */
export function destination(id: string): Thing | undefined {
  if (director.stage.things.length || (id !== 'left' && id !== 'right')) return director.item(id)
  const { x } = studioMarks[id]
  return { id, label: id + ' mark', words: [], stand: studioMarks[id], at: [x, 1.4, 0] }
}

/** Wait for physical arrival before a clue, reply or switch change is earned.
 * A portable prop may have moved, or someone else may have used a switch. */
export function inspect(
  drive: TouchDrive,
  item: Thing,
  listener: TouchRole | undefined,
  done: Done,
  on?: boolean,
  move?: 'wave' | 'bow' | 'clap'
) {
  if (!item.stand) return done(false)
  const role = drive.role
  drive.go(item.stand, (reached) => {
    const actor = drive.position(role)
    const current = destination(item.id)
    if (!reached || !actor || !current?.stand || distance(actor, current.stand) > 0.32) {
      drive.cast.demonstration = undefined
      return done(false)
    }
    const operating = on !== undefined && !!current.use && director.using.includes(item.id) !== on
    const target = operating ? (current.use?.hand ?? current.at) : current.at
    if (role) drive.signal(role, operating ? 'use' : 'inspect', target, 0, listener, 1850)
    else if (director.item(item.id)) direct(operating ? { do: 'touch', what: item.id } : { do: 'point', at: item.id })
    else direct({ do: 'perform', move: move ?? (item.id === 'left' ? 'pose' : 'bow') })
    if (listener !== undefined && listener !== role && drive.position(listener)) {
      drive.peerRole = listener
      // Follow the demonstration before acknowledging the person showing it.
      drive.signal(listener, 'nod', target, operating ? 910 : 560, role, 410)
    }
    if (!operating) return done(true)
    drive.onContact(() => {
      const point = drive.position(role)
      done(!!point && (!!role || !!director.touch) && director.operateAt(item.id, on, point))
    })
  })
  // Give the resident time to approach while the visitor is still walking.
  if ((listener === 1 || listener === 3) && listener !== role && drive.cast.firstAt)
    drive.cast.demonstration = { listener, stand: item.stand }
}
