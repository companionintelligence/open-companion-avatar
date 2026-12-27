import {
  Walker,
  clear,
  distance,
  nearestFree,
  segmentDistance,
  type Area,
  type Point,
  type Thing,
  type Vec3
} from '@ci-avatar/engine/walk'
import type { TouchRole } from '../../stage/touchDrive'
import type { Articulation } from '../dioramas/voices'
import type { Role } from './sceneCast'
import { manualMotion, poseOf, type ManualWalk } from './manualWalk'

export type { ManualWalk }

export type Signal = { kind: 'wave' | 'nod' | 'inspect' | 'use'; at: Vec3; start: number }

export type Performance = {
  exchange?: import('./exchangePlay').ExchangeRun
  workReady?: boolean
  exhibit?: 0 | 1 | 2
  waiting?: { listener: TouchRole; speaker: TouchRole }
  signals?: Partial<Record<0 | 1 | 2 | 3, Signal>>
  demonstration?: { listener: 1 | 3; stand: Point }
  approach?: Point
  /** Partner, host and (in dioramas) the first resident. The visitor's avatar has its own director. */
  manual?: Partial<Record<1 | 2 | 3, ManualWalk>>
  firstAt?: Point
  partner?: string
  station?: Point
  routine?: { role: 1 | 2; at: Point; stand?: Point }
  reportPosition?: (point: Point) => void
  listeningTo?: Point
  addressing?: boolean
  visitorAt?: Point
  visitorSpeaking?: boolean
  visitorMood?: 'cooperate' | 'contest'
  visitorView?: (aspect: number, fov: number) => { eye: Vec3; target: Vec3 } | undefined
  guestAt?: Point
  guestSpeaking?: boolean
  speaking?: Role
  since: number
  voice?: () => Articulation | undefined
}

/** Never countermand a direction, or occupy the visitor's own working mark. */
export function routineStation(show: Performance, role: 1 | 2, lead: Point) {
  const job = show.routine
  if (
    !job ||
    show.visitorAt ||
    job.role !== role ||
    show.station ||
    show.manual ||
    show.approach ||
    show.waiting ||
    show.demonstration ||
    show.signals?.[role] ||
    show.addressing ||
    (!job.stand && (show.guestSpeaking || show.speaking !== undefined))
  )
    return
  const peer = role === 1 ? show.guestAt : show.listeningTo
  if (
    distance(job.at, lead) < 0.88 ||
    (peer && distance(job.at, peer) < 0.8) ||
    (show.firstAt && distance(job.at, show.firstAt) < 0.8)
  )
    return
  return job.at
}

/** One inspection gesture per arrival. This is visual work only. A switch
 * or story action still needs confirmation from the director. */
export function routineGesture() {
  let last: Point | undefined
  let signal: Signal | undefined
  return (things: readonly Thing[], station: Point | undefined, actor: Point, stand = station) => {
    if (!station || distance(station, actor) > 0.26) {
      last = signal = undefined
      return
    }
    if (last !== station) {
      last = station
      const item = things.find((t) => t.stand === stand || (stand && t.stand && distance(t.stand, stand) < 0.001))
      signal = item && { kind: 'inspect', at: item.use?.hand ?? item.at, start: performance.now() }
    }
    return signal
  }
}

export function waitingFor(show: Performance, role: TouchRole, lead: Point) {
  if (show.waiting?.listener !== role) return
  switch (show.waiting.speaker) {
    case 0:
      return lead
    case 1:
      return show.listeningTo
    case 2:
      return show.guestAt
    case 3:
      return show.firstAt
  }
}

// The kitchen guide, the guest and the other resident can all take the
// floor. A listener looks at that person, not always at the page avatar.
export function speakerAt(show: Performance, role: TouchRole, lead: Point) {
  const inviter = waitingFor(show, role, lead)
  if (inviter) return inviter
  if (show.visitorSpeaking) return show.visitorAt
  if (show.guestSpeaking) return role === 2 ? undefined : show.guestAt
  if (show.speaking === 1) return role === 1 ? undefined : show.listeningTo
  if (show.speaking === 0) return role === 3 ? undefined : (show.firstAt ?? lead)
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
    approach?: Point,
    invitedBy?: Point,
    visitor?: Point
  ) => {
    const dt = Math.min(0.08, step)
    if (manual) {
      reserved = aside = undefined
      if (!held) walker.stop()
      held = true
      return steer(manual, dt, lead, other, guest, visitor)
    }
    if (held || previous !== station) {
      if (held) walker.stop()
      held = false
      previous = station
      cooldown = 0
      last = { x: Infinity, z: Infinity }
    }
    cooldown -= dt
    let area = floor
    for (const person of [other, guest, visitor]) {
      if (person && distance(person, walker.position) > 0.7) {
        area = { ...area, circles: [...area.circles, { ...person, radius: 0.32 }] }
      }
    }
    const gap = distance(lead, walker.position)
    // An invited listener holds the meeting point instead of following
    // the lead around a counter while the speaker is walking towards them.
    if (invitedBy && gap >= 0.8) {
      if (walker.mode !== 'Stay') walker.stop()
      walker.facing = invitedBy
      walker.tick(dt, area, lead, 0)
      last = { ...lead }
      cooldown = 0.4
      return poseOf(walker)
    }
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
      station && distance(station, walker.position) < 0.32
        ? { x: station.x, z: station.z - 1 }
        : visitor
          ? { x: visitor.x, z: visitor.z + 0.34 }
          : lead
    walker.tick(dt, area, lead, 0)
    return poseOf(walker)
  }
}

/** A companion takes the same navigable aisle as a manually directed visit.
 * Retry a route if another actor was crossing it, without commanding the
 * walker afresh each frame. Removing the assignment releases it to go home. */
export function routineWalk() {
  let goal: Point | undefined
  let retry = 0
  const input: ManualWalk = { right: 0, forward: 0, look: 0, moving: false }
  return (station: Point | undefined, actor: Point | undefined, dt: number) => {
    if (!station) {
      goal = input.target = undefined
      return
    }
    if (
      station !== goal ||
      (!input.target && (retry -= dt) <= 0 && actor && Math.hypot(station.x - actor.x, station.z - actor.z) > 0.24)
    ) {
      goal = input.target = station
      retry = 1.2
    }
    return input
  }
}
