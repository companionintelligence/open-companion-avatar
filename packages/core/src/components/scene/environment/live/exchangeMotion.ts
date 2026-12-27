import { distance, free, lengthOf, nearestFree, route, type Area, type Point, type Vec3 } from '@ci-avatar/engine/walk'
import type { Pose } from '../dioramas/stories'
import { guestFloor } from './manualWalk'
import { exchangeHandle, exchangeInside, exchangeTop } from './exchangeKit'
import type { ContactCue, ContactGesture } from './contactRig'
import { workSite, type ExchangePhase, type WorkMark } from './exchangePlay'
import type { ExchangeStory } from './exchangeStories'

const ease = (t: number, start: number, end: number) => {
  const f = Math.max(0, Math.min(1, (t - start) / (end - start)))
  return f * f * (3 - 2 * f)
}
const mix = (a: number, b: number, f: number) => a + (b - a) * f
const turn = (a: number, b: number, f: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * f
const blend = (a: Vec3, b: Vec3, f: number): Vec3 => [mix(a[0], b[0], f), mix(a[1], b[1], f), mix(a[2], b[2], f)]
const grasp: Record<ExchangeStory['shape'], ContactGesture> = {
  tin: 'Cup',
  vial: 'Pinch',
  lantern: 'Handle',
  tool: 'Handle',
  reel: 'HelpLift',
  cartridge: 'Pinch',
  key: 'OfferRing',
  sample: 'Cup',
  spool: 'Cup',
  folio: 'Pinch'
}

// Local metres, facing the opening at +Z. These are contact windows rather
// than independent wrist keyframes. One transform drives the object and both
// palms throughout the overlapping grip. There is no reparent on release.
export const gates = [3.5, 7.8, 10.6, 15.8]
export function workMotion(story: ExchangeStory, t: number) {
  const span = (a: number, b: number) => ease(t, a, b)
  const window = (a: number, b: number, c: number, d: number) => span(a, b) * (1 - span(c, d))
  const phase: ExchangePhase =
    t < 3.5 ? 'open' : t < 6.05 ? 'lift' : t < 7.8 ? 'pass' : t < 10.6 ? 'pair' : t < 13.1 ? 'place' : 'close'
  const opening = window(0.82, 2.02, 13.93, 15.04)
  const pull = exchangeHandle(opening)
  const focus = span(7.8, 10.6)
  const shared = Math.sin(Math.PI * focus)
  const lift = span(4.35, 5.12)
  const offer = span(5.12, 6.78)
  const pass: Vec3 = [0, 1.185, 0.596]
  const present: Vec3 = [-0.04, 1.295, 0.575]
  const front: Vec3 = [0.038, 1.085, 0.365]
  const clear: Vec3 = [-0.002, 1.385, 0.41]
  const high: Vec3 = [0.065, 1.375, 0.073]
  let item = blend(exchangeInside, front, lift)
  item = blend(item, pass, offer)
  item = blend(item, present, span(7.32, 8.22))
  item = blend(item, clear, span(10.6, 11.44))
  item = blend(item, high, span(11.44, 12.08))
  item = blend(item, exchangeTop, span(12.08, 12.53))
  const small = story.shape === 'key' || story.shape === 'vial' || story.shape === 'tool'
  const roll = shared * (story.shape === 'reel' || story.shape === 'spool' ? 0.84 : 0.24)
  const offset = small ? 0.032 : 0.05
  const sideGrip = (side: number): Vec3 => [
    item[0] + side * offset * Math.cos(roll),
    item[1] + side * offset * Math.sin(roll),
    item[2] + side * 0.006
  ]
  const cue = (
    hand: ContactCue['hand'],
    gesture: ContactGesture,
    target: Vec3,
    weight: number,
    grip: number,
    progress = 0
  ): ContactCue => ({ hand, gesture, target, weight, grip, progress })
  const partner =
    t < 3
      ? cue('Left', 'Handle', pull, window(0.1, 0.61, 2.27, 2.89), window(0.61, 0.82, 2.02, 2.27))
      : t < 9.3
        ? cue('Right', grasp[story.shape], sideGrip(1), window(3.5, 4.08, 8.56, 9.26), window(4.08, 4.35, 8.22, 8.56))
        : cue(
            'Right',
            'Point',
            [item[0] + 0.075, item[1] + 0.05, item[2]],
            window(9.3, 9.7, 10.34, 10.86),
            0,
            span(9.3, 10.86)
          )
  const guest =
    t < 5
      ? cue('Right', 'Beckon', [-0.21, 1.25, 0.74], window(2.3, 2.7, 4.42, 4.92), 0, span(2.3, 4.92))
      : t < 13.1
        ? cue(
            'Right',
            small ? 'ReceiveRing' : 'HelpLift',
            sideGrip(-1),
            window(5.75, 6.78, 12.78, 13.09),
            window(6.78, 7.18, 12.53, 12.78)
          )
        : cue('Right', 'Handle', pull, window(13.1, 13.71, 15.34, 15.79), window(13.71, 13.93, 15.04, 15.34))
  const holder = t < 4.35 ? 'shelf' : t < 7.18 ? 'partner' : t < 8.56 ? 'both' : t < 12.53 ? 'guest' : 'top'

  // Small shuffles clear the door and bring each shoulder alongside the shelf.
  const post = (x: number, z: number, yaw: number): Pose => ({ x, z, yaw, weight: 0, distance: 0 })
  function shift(p: Pose, x: number, z: number, yaw: number, a: number, b: number) {
    const f = span(a, b)
    const length = Math.hypot(x - p.x, z - p.z)
    return {
      x: mix(p.x, x, f),
      z: mix(p.z, z, f),
      yaw: turn(p.yaw, yaw, f),
      distance: p.distance + length * f,
      weight: p.weight + Math.min(0.68, length * 2) * Math.sin(Math.PI * f)
    }
  }
  let a = post(0.205, 0.618, -2.77)
  a = shift(a, 0.372, 0.439, -2.02, 2.56, 3.53)
  a = shift(a, 0.446, 0.527, -1.25, 5.32, 6.47)
  a = shift(a, 0.59, 0.595, -1.65, 10.8, 12.35)
  let b = post(-0.59, 0.72, 1.59)
  b = shift(b, -0.458, 0.539, 1.4, 4.95, 6.25)
  b = shift(b, -0.4, 0.211, 1.69, 10.7, 11.86)
  b = shift(b, -0.262, 0.672, 2.52, 12.84, 13.68)
  b = shift(b, -0.185, 0.56, 2.76, 14.2, 14.83)
  const look = phase === 'open' || phase === 'close' ? pull : item
  const actors: [WorkMark, WorkMark] = [
    { mark: a, hand: partner, gaze: t > 5.28 && t < 6.28 ? [b.x, 1.54, b.z] : look },
    { mark: b, hand: guest, gaze: t < 0.9 || (t > 8.7 && t < 9.55) ? [a.x, 1.55, a.z] : look }
  ]
  return { phase, opening, item, roll, focus, actors, holder }
}

// Follow the real floor polygons to the work marks, preserving the phase of
// the walk cycle. On departure walk the route back to each original mark.
function pathFor(from: Pose, to: Pose, area: Area, avoid: Point[]) {
  const circles = [...area.circles]
  for (const p of avoid) {
    const r = Math.min(0.35, distance(from, p) - 0.32, distance(to, p) - 0.32)
    if (r > 0.01) circles.push({ ...p, radius: r })
  }
  const room = { ...area, circles }
  const start = free(from, room) ? from : nearestFree(from, room, 1.25)
  const path = start ? route(start, to, room) : []
  if (!path.length) return
  if (start !== from) path.unshift(from)
  const length = lengthOf(path)
  const duration = length / 1.21 + 0.8
  return {
    duration,
    sample(seconds: number): Pose {
      const at = Math.max(0, Math.min(1, (seconds - 0.32) / (duration - 0.64)))
      let rest = at * length
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          b = path[i],
          d = distance(a, b)
        if (rest > d && i < path.length - 1) {
          rest -= d
          continue
        }
        const f = d ? rest / d : 1
        const heading = Math.atan2(b.x - a.x, b.z - a.z)
        const next = path[i + 1]
        const bend = next
          ? turn(heading, Math.atan2(next.x - b.x, next.z - b.z), ease(f, Math.max(0, 1 - 0.18 / d), 1))
          : heading
        const yaw = turn(turn(from.yaw, bend, ease(seconds, 0, 0.42)), to.yaw, ease(seconds, duration - 0.44, duration))
        return {
          x: mix(a.x, b.x, f),
          z: mix(a.z, b.z, f),
          yaw,
          distance: from.distance + length * at,
          weight: ease(seconds, 0.24, 0.55) * (1 - ease(seconds, duration - 0.59, duration - 0.18))
        }
      }
      return to
    }
  }
}

// Stagger departures where the actors would otherwise cross within a
// shoulder's width. Re-check both the moving and waiting portions.
function together(first: ReturnType<typeof pathFor>, second: ReturnType<typeof pathFor>, scale: number) {
  if (!first || !second) return
  for (let i = 0; i <= 30; i++) {
    const waitA = i % 2 ? Math.ceil(i / 2) * 0.24 : 0
    const waitB = i % 2 ? 0 : i * 0.12
    const duration = Math.max(first.duration + waitA, second.duration + waitB)
    let clear = true
    for (let t = 0; t < duration; t += 0.08) {
      if (distance(first.sample(t - waitA), second.sample(t - waitB)) < Math.min(0.68, 0.66 * scale)) {
        clear = false
        break
      }
    }
    if (clear)
      return { duration, at: (i: number, t: number) => (i === 0 ? first.sample(t - waitA) : second.sample(t - waitB)) }
  }
}

export function planWork(
  story: ExchangeStory,
  floor: Area,
  table: Vec3,
  initial: [Pose, Pose],
  scale: number,
  avoid: Point[]
) {
  const site = workSite(table[0])
  const point = (v: Vec3): Vec3 => [site.x + v[0] * scale, v[1] * scale, site.z + v[2] * scale]
  const place = (p: Pose): Pose => ({
    ...p,
    x: site.x + p.x * scale,
    z: site.z + p.z * scale,
    distance: p.distance * scale
  })
  const start = workMotion(story, 0).actors.map((a) => place(a.mark))
  const end = workMotion(story, gates[3]).actors.map((a) => place(a.mark))
  // The navigation grid normally reserves 30 cm for an adult body. The
  // cabinet and both workers scale together, including their approach lanes.
  const room = {
    ...floor,
    circles: floor.circles.map((c) =>
      c.x === site.x && c.z === site.z ? { ...c, radius: Math.max(0, 0.57 * scale - 0.3) } : c
    )
  }
  const areas = [room, guestFloor(room, table)]
  const walks = initial.map((p, i) => pathFor(p, start[i], areas[i], [...avoid, start[1 - i]]))
  const returns = initial.map((p, i) => pathFor(end[i], p, areas[i], [...avoid, initial[1 - i]]))
  const arrival = together(walks[0], walks[1], scale)
  const departure = together(returns[0], returns[1], scale)
  if (!arrival || !departure) return
  const approach = arrival.duration
  const exit = departure.duration
  const duration = approach + gates[3] + exit
  return {
    site,
    approach,
    duration,
    sample(time: number) {
      const beat = time - approach
      const t = Math.max(0, Math.min(gates[3], beat))
      const frame = workMotion(story, t)
      const phase: ExchangePhase = beat < 0 ? 'walk' : beat >= gates[3] ? 'return' : frame.phase
      for (const [i, actor] of frame.actors.entries()) {
        actor.gaze = point(actor.gaze)
        if (actor.hand) actor.hand.target = point(actor.hand.target)
        actor.mark = place(actor.mark)
        actor.mark.distance += arrival.at(i, approach).distance
        if (phase === 'walk') actor.mark = arrival.at(i, time)
        if (phase === 'return') actor.mark = departure.at(i, beat - gates[3])
        if (phase === 'walk' || phase === 'return') {
          actor.hand = undefined
          actor.gaze = [actor.mark.x + Math.sin(actor.mark.yaw), 1.46 * scale, actor.mark.z + Math.cos(actor.mark.yaw)]
        }
      }
      return { ...frame, phase }
    }
  }
}
