import { studioMarks } from './encounters'
import { direct, director, type TouchDrive, type TouchRole } from '@ci-avatar/core'
import { distance, nearestFree, type Area, type Point, type Thing, type Vec3 } from '@ci-avatar/engine/walk'

type Done = (success: boolean) => void

/** A conversation has a standing distance. Approach from the near side of
 * the other actor, keeping the far side of a desk or handrail out of the route. */
export function meetingSpot(from: Point, other: Point, floor: Area) {
  const gap = distance(from, other)
  const direction = Math.atan2(from.x - other.x, from.z - other.z)
  const radius = Math.min(1.12, Math.max(0.9, gap))
  return nearestFree(
    {
      x: other.x + Math.sin(direction) * radius,
      z: other.z + Math.cos(direction) * radius
    },
    floor,
    0.96,
    (at) => distance(at, other) >= 0.83 && distance(at, other) < 1.65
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
    if (!a || !b || !reached || (meet && distance(a, b) > 1.9)) return done(false)
    drive.peerRole = other
    drive.signal(self, 'wave', eyes(b))
    drive.signal(other, meet ? 'nod' : 'wave', eyes(a), 500)
    if (!self || !other) direct({ do: 'perform', move: !other && meet ? 'nod' : 'wave' })
    done(true)
  }
  if (!meet) return exchange(true)
  const spot = meetingSpot(here, there, floor)
  if (spot) drive.go(spot, exchange)
  else done(false)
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
  on?: boolean
) {
  if (!item.stand) return done(false)
  const role = drive.role
  drive.go(item.stand, (reached) => {
    const actor = drive.position(role)
    const current = destination(item.id)
    if (!reached || !actor || !current?.stand || distance(actor, current.stand) > 0.32) return done(false)
    const operating = on !== undefined && !!current.use && director.using.includes(item.id) !== on
    const target = operating ? (current.use?.hand ?? current.at) : current.at
    if (role) drive.signal(role, operating ? 'use' : 'inspect', target)
    else if (director.item(item.id))
      direct(operating ? { do: 'touch', what: item.id } : { do: 'point', at: item.id })
    else direct({ do: 'perform', move: item.id === 'left' ? 'pose' : 'bow' })
    if (listener !== undefined && listener !== role && drive.position(listener)) {
      drive.peerRole = listener
      drive.signal(listener, 'nod', target, 510)
      if (!listener) direct({ do: 'perform', move: 'nod' })
    }
    if (!operating) return done(true)
    drive.onContact(() => {
      const point = drive.position(role)
      done(!!point && (!!role || !!director.touch) && director.operateAt(item.id, on, point))
    })
  })
}
