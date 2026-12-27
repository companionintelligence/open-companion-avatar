import { Walker, clear, distance, free, nearestFree, type Area, type Point, type Vec3 } from '@ci-avatar/engine/walk'
import { poseOf } from './manualWalk'
import type { Performance, Signal } from './performance'

const turn = Math.PI * 2
const step = (p: Point, angle: number, radius: number): Point => ({
  x: p.x + radius * Math.cos(angle),
  z: p.z + radius * Math.sin(angle)
})

// A visitor can arrive after the hosts have walked away from their starting
// marks. Find a shoulder with elbow room and an actual clear aisle to it.
export function arrival(floor: Area, host: Point, others: Point[]) {
  const people = [host, ...others]
  const room = occupied(floor, people)
  let best = Infinity
  let destination: Point | undefined
  let entrance: Point | undefined
  for (const radius of [1.05, 0.91, 1.25, 1.55]) {
    for (let i = 0; i < 24; i++) {
      const spot = step(host, (turn * i) / 24, radius)
      const depth = spot.z - host.z
      const cost = Math.abs(radius - 1.05) + Math.abs(depth + 0.16) + (spot.x < host.x ? 0.16 : 0)
      if (cost >= best || !free(spot, room) || others.some((p) => distance(spot, p) < 0.83)) continue
      for (const length of [1.38, 1.04, 0.73, 0.52]) {
        if (cost + (1.38 - length) * 0.35 >= best) break
        for (let j = 0; j < 16; j++) {
          // Prefer an entrance from behind this group, not across someone's face.
          const from = step(spot, -Math.PI / 2 + (turn * j) / 16, length)
          if (!clear(from, spot, room)) continue
          const score =
            cost + (1.38 - length) * 0.35 + Math.abs(from.x - spot.x) * 0.27 + Math.max(0, from.z - spot.z) * 0.24
          if (score >= best) continue
          best = score
          destination = spot
          entrance = from
        }
      }
    }
  }
  if (destination && entrance) return { destination, entrance }
  const spill = nearestFree(host, room, 3.6, (p) => distance(p, host) >= 0.8)
  if (spill) return { destination: spill, entrance: spill }
}

function occupied(floor: Area, people: Point[], at?: Point): Area {
  const circles = [...floor.circles]
  for (const p of people) {
    // A manually driven actor may be walking into this actor's space. Permit
    // walking out of their clearance, never stepping further into it.
    const radius = at ? Math.min(0.39, distance(p, at) - 0.301) : 0.39
    if (radius > 0) circles.push({ x: p.x, z: p.z, radius })
  }
  return { ...floor, circles }
}

/** Use a stable, front-facing two-shot. During the entrance keep the camera
 * on the hosts' meeting point, not attached to the approaching walk cycle. */
export function meetingView(
  host: Point,
  guest: Point,
  ground: number,
  scale: number,
  aspect: number,
  fov: number,
  lead: Point
): { eye: Vec3; target: Vec3 } {
  const d = Math.max(0.01, distance(host, guest))
  const sign = host.x > guest.x ? -1 : 1
  const x = ((host.z - guest.z) * sign) / d
  const z = Math.max(0.01, Math.abs(host.x - guest.x) / d)
  const portrait = aspect < 0.95
  const half = Math.tan((Math.PI * fov) / 360)
  const width = Math.max(0.16, half * aspect)
  let back = Math.min(5.85, Math.max(2.83 * scale, (d * 0.5 + 0.42 * scale) / (width * (portrait ? 0.94 : 0.74))))
  const middle = { x: (host.x + guest.x) / 2, z: (host.z + guest.z) / 2 }
  let shift = 0
  if (!portrait) {
    // On a wide screen the invitation occupies the left edge. If the local lead
    // is standing just beyond the pair, make room for their reaction too.
    const lateral = (middle.x - lead.x) * z - (middle.z - lead.z) * x
    const depth = (lead.x - middle.x) * x + (lead.z - middle.z) * z
    if (lateral > d * 0.5 + 0.3 && lateral < 2.1 && Math.abs(depth) < 1) {
      back = Math.max(back, (lateral + d * 0.5 + 0.56) / (width * 1.18) + Math.max(0, depth))
      shift = Math.min(0.82 * width * back - d * 0.5, lateral - 0.22 * width * (back - depth))
    }
    shift = Math.max(shift, Math.min(0.89, back * width * 0.23))
  }
  const cx = middle.x - z * shift
  const cz = middle.z + x * shift
  const y = ground + (portrait ? 1.73 * scale + back * half * 0.2 : 1.16 * scale)
  return { target: [cx, y, cz], eye: [cx + x * back, ground + 1.82 * scale, cz + z * back] }
}

export function visitorMotion(floor: Area) {
  let walker: Walker | undefined
  let reserved: Point | undefined
  let destination: Point | undefined
  let retry = 0
  let arrived = false
  let gesture: Signal | undefined
  let last: Performance['visitorMood']
  return (show: Performance, lead: Point, dt: number, now: number) => {
    const host = show.listeningTo
    if (!host) return
    const others = [lead, show.firstAt, show.guestAt].filter((p): p is Point => !!p)
    const people = [host, ...others]
    retry -= Math.min(dt, 0.1)
    const crowded = destination && people.some((p) => distance(p, destination!) < 0.75)
    if (retry <= 0 && (!walker || !reserved || distance(host, reserved) > 0.64 || crowded)) {
      retry = 0.6
      const route = arrival(floor, host, others)
      if (route) {
        const { entrance } = route
        destination = route.destination
        reserved = { x: host.x, z: host.z }
        if (!walker) {
          walker = new Walker(entrance, Math.atan2(destination.x - entrance.x, destination.z - entrance.z))
          walker.solid = false
          walker.pace = 1.06
        }
        walker.command('Walk', destination)
      }
    }
    if (!walker || !destination) return
    const gaze = (show.guestSpeaking && show.guestAt) || (show.speaking === 0 && (show.firstAt ?? lead)) || host
    walker.facing = { x: gaze.x, z: gaze.z + 0.34 }
    walker.tick(dt, occupied(floor, people, walker.position), lead, 0)
    const mark = poseOf(walker)
    // Let the walk finish and the greeting play once, even if the hosts
    // have already proposed a contest before this model finished loading.
    const greeted = gesture && now - gesture.start >= 2400
    if (walker.mode === 'Stay' && mark.weight < 0.14 && (!arrived || (greeted && show.visitorMood !== last))) {
      last = arrived ? show.visitorMood : undefined
      arrived = true
      gesture = {
        kind: last === 'cooperate' ? 'nod' : last === 'contest' ? 'inspect' : 'wave',
        at: [host.x, last === 'contest' ? 1.2 : 1.54, host.z],
        start: now
      }
    }
    return { mark, gesture, gaze, host, destination }
  }
}
