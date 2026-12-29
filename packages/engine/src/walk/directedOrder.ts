import type { Action } from './commands'
import type { Director, Thing, Trouble } from './director'
import { distance, free, type Area, type Point } from './navigation'

/** One request from the scene interface. The caller owns request IDs and replay. */
export interface DirectedOrder {
  /** A synchronous, read-only check of the visit and the current actor's grant. */
  allow: () => boolean
  /** Fired once, at the state change itself, even if the rest of the animation is cut short. */
  settle: (status: 'completed' | 'refused' | 'cancelled' | 'failed', trouble?: Trouble) => void
  /** The caller supplies the explanation, once it knows what actually happened. */
  silent?: boolean
}

export interface PendingOrder {
  request: DirectedOrder
  approach?: Point
  check: () => Trouble | undefined
}

function allowed(request: DirectedOrder) {
  try {
    return request.allow() === true
  } catch {
    return false
  }
}

/** Capture the geometry by value as well as the identity. A moved object can keep its ID and vertex count. */
function geometry(thing: Thing | undefined) {
  return thing && JSON.stringify([thing.at, thing.stand, thing.use?.hand, thing.slot?.at, thing.slot?.stand])
}

/** One offered operation at a time. Putting a thing down never grants a second operation to pick it up. */
export function prepareOrder(
  actor: Director,
  action: Action,
  request: DirectedOrder
): PendingOrder | undefined {
  if (action.do !== 'show' && action.do !== 'fetch' && action.do !== 'use') return
  if (!allowed(request)) return
  const { stage, carrying } = actor
  const unique = (id: string) => {
    const matches = stage.things.filter((thing) => thing.id === id)
    return matches.length === 1 ? matches[0] : undefined
  }
  const { what } = action
  const target = unique(what)
  if (!target) return
  if (action.do === 'use' && (!target.use || typeof action.on !== 'boolean' || carrying)) return
  const to = action.do === 'fetch' ? action.to : undefined
  if (action.do === 'fetch' && (!target.portable || (to ? carrying !== what : !!carrying))) return
  const surface = to ? unique(to) : undefined
  if (to && !surface?.slot) return
  const site = () => surface ?? actor.item(what)
  const expected = geometry(site())
  const fixture = actor.placements.get(what)
  const pending: PendingOrder = {
    request,
    check() {
      if (!allowed(request)) return 'unknown'
      if (
        actor.stage !== stage ||
        unique(what) !== target ||
        (to && unique(to) !== surface) ||
        actor.carrying !== carrying ||
        actor.placements.get(what) !== fixture ||
        geometry(site()) !== expected
      )
        return 'blocked'
      if (action.do === 'use') {
        if (!target.use) return 'unknown'
        if (actor.using.includes(what) === action.on) return 'already'
        if (what === 'receiver' && action.on && actor.placements.get('parcel') !== what) return 'blocked'
      }
      if (action.do === 'fetch') {
        if (!target.portable || (to && !surface?.slot)) return 'unknown'
        if (
          to &&
          stage.things.some(
            (t) => t.portable && t.id !== what && (actor.placements.get(t.id) ?? t.portable.home) === to
          )
        )
          return 'occupied'
      }
      return undefined
    }
  }
  return pending
}

/** Reject an obstructed or missed mark and an out-of-reach switch, even after a successful walk. */
export function contactTrouble(actor: Director, pending: PendingOrder, ground: Area) {
  const trouble = pending.check()
  if (trouble) return trouble
  if (!pending.approach || distance(actor.position, pending.approach) > 0.22 || !free(actor.position, ground))
    return 'blocked'
  if (actor.current?.do === 'show') return
  const hand = actor.touch
  if (
    !hand ||
    !hand.every(Number.isFinite) ||
    hand[1] < 0 ||
    hand[1] > 2.15 ||
    distance(actor.position, { x: hand[0], z: hand[2] }) > 1.15
  )
    return 'blocked'
}
