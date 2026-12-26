import {
  Walker,
  clear,
  distance,
  nearestFree,
  segmentDistance,
  type Area,
  type Point,
  type Vec3
} from '@ci-avatar/engine/walk'
import type { Articulation } from '../dioramas/voices'
import type { Role } from './sceneCast'
import { manualMotion, poseOf, type ManualWalk } from './manualWalk'

export type { ManualWalk }

export type Signal = { kind: 'wave' | 'nod' | 'inspect' | 'use'; at: Vec3; start: number }

export type Performance = {
  signals?: Partial<Record<0 | 1 | 2 | 3, Signal>>
  approach?: Point
  /** Partner, host and (in dioramas) the first resident. The visitor's avatar has its own director. */
  manual?: Partial<Record<1 | 2 | 3, ManualWalk>>
  firstAt?: Point
  partner?: string
  station?: Point
  reportPosition?: (point: Point) => void
  listeningTo?: Point
  addressing?: boolean
  guestAt?: Point
  guestSpeaking?: boolean
  speaking?: Role
  since: number
  voice?: () => Articulation | undefined
}

/** A second walker uses the same free floor and steering as the lead. Keep a
 * shoulder clear for the hand doing the work, and yield when the lead moves. */
export function companionWalk(floor: Area, start: Point, side: number) {
  const spot = nearestFree(
    { x: start.x + side * 0.86, z: start.z - 0.35 },
    floor,
    2.8,
    (p) => distance(p, start) >= 0.78
  )
  if (!spot) return
  const walker = new Walker(spot, Math.atan2(start.x - spot.x, start.z - spot.z) * 0.62)
  walker.yields = true
  walker.pace = 1.03
  let last = { ...start }
  let previous: Point | undefined
  let cooldown = 0
  let reserved: Point | undefined
  let aside: Point | undefined
  const steer = manualMotion(walker, floor)
  let held = false
  return (
    lead: Point,
    step: number,
    other?: Point,
    station?: Point,
    manual?: ManualWalk,
    guest?: Point,
    approach?: Point
  ) => {
    const dt = Math.min(0.08, step)
    if (manual) {
      reserved = aside = undefined
      if (!held) walker.stop()
      held = true
      return steer(manual, dt, lead, other, guest)
    }
    if (held || previous !== station) {
      if (held) walker.stop()
      held = false
      previous = station
      cooldown = 0
      last = { x: Infinity, z: Infinity }
    }
    cooldown -= dt
    const area =
      other && distance(other, walker.position) > 0.7
        ? { ...floor, circles: [...floor.circles, { ...other, radius: 0.32 }] }
        : floor
    const gap = distance(lead, walker.position)
    // A narrow counter can trap a listener if they only step aside once
    // the other actor is already there. Reserve the destination in advance.
    if (approach !== reserved) {
      reserved = approach
      aside = undefined
      if (approach && distance(walker.position, approach) < 0.85) {
        aside = nearestFree(
          walker.position,
          area,
          1.65,
          (p) =>
            segmentDistance(p, lead, approach) >= 0.9 &&
            segmentDistance(lead, walker.position, p) >= Math.min(0.65, gap) &&
            clear(walker.position, p, area)
        )
        if (aside) walker.stop()
      }
    }
    if (aside && clear(walker.position, aside, area)) {
      walker.shuffle(aside, 1.22, dt)
      if (distance(walker.position, aside) < 0.01) {
        aside = undefined
        cooldown = 1.2
        last = { ...lead }
      }
      return poseOf(walker)
    }
    if (station && distance(station, lead) > 0.88) {
      if (cooldown <= 0 && distance(station, walker.position) > 0.18) {
        walker.command('Walk', station)
        cooldown = 1.2
      }
    } else if (cooldown <= 0 && (distance(last, lead) > 0.47 || gap < 0.68 || gap > 1.98)) {
      last = { ...lead }
      cooldown = 0.65
      const target = nearestFree(
        { x: lead.x + side * 0.93, z: lead.z - 0.48 },
        area,
        2.3,
        (p) => distance(p, lead) > 0.8 && distance(p, lead) < 1.74
      )
      if (target && distance(target, walker.position) > 0.3) walker.command('Walk', target)
    }
    walker.facing =
      station && distance(station, walker.position) < 0.32 ? { x: station.x, z: station.z - 1 } : lead
    walker.tick(dt, area, lead, 0)
    return poseOf(walker)
  }
}
