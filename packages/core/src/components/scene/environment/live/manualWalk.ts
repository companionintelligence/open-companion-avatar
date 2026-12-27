import {
  Walker,
  delta,
  distance,
  free,
  inside,
  nearestFree,
  waysFrom,
  type Area,
  type Point,
  type Vec3
} from '@ci-avatar/engine/walk'
import type { Pose } from '../dioramas/stories'

/** One actor's live controls. A new point starts a route. Clearing it or moving the stick cancels it. */
export type ManualWalk = {
  right: number
  forward: number
  look: number
  target?: Point
  moving: boolean
}

export function poseOf(walker: Walker): Pose {
  const { x, z } = walker.position
  return {
    x,
    z,
    yaw: walker.yaw,
    distance: walker.travelled,
    weight: Math.min(1, walker.speed / 0.82)
  }
}

/** A person already too close can leave the group, but can't step any closer. */
function occupied(floor: Area, from: Point, people: (Point | undefined)[]) {
  const circles = [...floor.circles]
  for (const p of people) {
    if (!p) continue
    const radius = Math.min(0.32, distance(from, p) - 0.3)
    if (radius > 0) circles.push({ x: p.x, z: p.z, radius })
  }
  return { ...floor, circles }
}

export function manualMotion(walker: Walker, floor: Area) {
  let goal: Point | undefined
  return (input: ManualWalk, dt: number, lead: Point, ...others: (Point | undefined)[]) => {
    const { right, forward, look } = input
    const steering = Math.hypot(right, forward) >= 0.15
    if (steering) input.target = undefined
    if (steering || input.target) {
      const area = occupied(floor, walker.position, [lead, ...others])
      if (steering) {
        if (walker.mode !== 'Stay') walker.stop()
        walker.steer(right, forward, look, dt, area)
      } else {
        if (input.target && input.target !== goal) {
          // Let the floor marker show the reachable spot, including any clearance adjustment.
          input.target = nearestFree(input.target, area, 0.64)
          if (input.target) walker.command('Walk', input.target)
          else walker.stop()
        }
        // All cast members are obstacles above. Don't also treat the lead as a
        // headset wearer to whom the walker spontaneously gives way.
        const solid = walker.solid
        walker.solid = false
        walker.tick(dt, area, lead, look)
        walker.solid = solid
        if (walker.mode === 'Stay') input.target = undefined
      }
    } else if (walker.mode !== 'Stay' || walker.speed) walker.stop()
    goal = input.target
    input.moving = steering || !!goal
    return poseOf(walker)
  }
}

/** Only the host may enter the service aisle. Keep the actual counter solid. */
export function guestFloor(floor: Area, [x, , z]: Vec3): Area {
  return {
    ...floor,
    objects: floor.objects.map((polygon) =>
      inside({ x, z }, polygon)
        ? polygon.map((corner) => ({
            ...corner,
            z: Math.max(z - 0.45, corner.z)
          }))
        : polygon
    )
  }
}

/** The two residents' standing marks are reserved for them on the lead's map. */
export function residentFloor(floor: Area, residents: [number, number][]): Area {
  return {
    ...floor,
    circles: floor.circles.filter((c) => !residents.some(([x, z]) => c.x === x && c.z === z))
  }
}

/** Scripted characters leave their mark under manual control, then walk back before resuming work. */
export function residentWalk(floor: Area) {
  let drive: ReturnType<typeof manualMotion> | undefined
  let walker: Walker
  let clearance: Point | undefined
  let visit: Point | undefined
  let retry = 0
  const home: ManualWalk = { right: 0, forward: 0, look: 0, moving: false }
  return (
    mark: Pose,
    dt: number,
    input: ManualWalk | undefined,
    lead: Point,
    others: (Point | undefined)[],
    previous?: Pose,
    demonstration?: Point
  ) => {
    if (!drive) {
      if (!input && !previous && !demonstration) return mark
      const start = previous ?? mark
      walker = new Walker(start, start.yaw)
      walker.travelled = start.distance
      drive = manualMotion(walker, floor)
      // Some handoffs start within arm's reach of a prop, inside the
      // clearance a route needs. Step back onto the walkable floor first.
      if (!free(start, floor)) clearance = nearestFree(start, floor) ?? mark
    }
    if (clearance) {
      walker.shuffle(clearance, 0.82, Math.min(0.05, dt))
      if (distance(clearance, walker.position) < 0.001) clearance = undefined
      if (input) input.moving = true
      return poseOf(walker)
    }
    if (demonstration !== visit) {
      visit = demonstration
      home.target = undefined
      walker.pace = 1
      retry = 0
      walker.stop()
    }
    if (input) {
      home.target = undefined
      retry = 0
      return drive(input, dt, lead, ...others)
    }
    if (demonstration) {
      // Reserve a separate viewing spot before the presenter arrives. Start
      // from the actual pose, including a handoff mid-stride, and keep it
      // until the next order so the listener stays for the reply.
      const gap = distance(walker.position, demonstration)
      if (!home.target && (retry -= dt) <= 0) {
        retry = 0.8
        if (gap < 0.8 || gap > 1.58) {
          const area = occupied(floor, walker.position, others)
          const path = waysFrom(walker.position, area)
          const heading = Math.atan2(walker.position.x - demonstration.x, walker.position.z - demonstration.z)
          const near = { x: demonstration.x + Math.sin(heading) * 1.1, z: demonstration.z + Math.cos(heading) * 1.1 }
          home.target = nearestFree(
            near,
            area,
            2.4,
            (p) =>
              distance(p, demonstration) >= 0.92 &&
              distance(p, demonstration) <= 1.48 &&
              distance(p, lead) > 0.72 &&
              path(p).length > 0
          )
        }
      }
      walker.pace = gap > 3 ? 1.24 : 1
      if (!home.target) {
        walker.stop()
        const turn = delta(
          walker.yaw,
          Math.atan2(demonstration.x - walker.position.x, demonstration.z - walker.position.z)
        )
        walker.yaw += Math.max(-4 * dt, Math.min(4 * dt, turn))
        return poseOf(walker)
      }
      return drive(home, dt, lead, ...others)
    }
    if (distance(walker.position, mark) < 0.02) {
      walker.stop()
      const turn = delta(walker.yaw, mark.yaw)
      if (Math.abs(turn) < 0.04) {
        drive = undefined
        return mark
      }
      walker.yaw += Math.max(-4 * dt, Math.min(4 * dt, turn))
      return poseOf(walker)
    }
    // A visitor can block the way home temporarily.
    if (!home.target && (retry -= dt) <= 0) {
      home.target = mark
      retry = 1
    }
    return drive(home, dt, lead, ...others)
  }
}
