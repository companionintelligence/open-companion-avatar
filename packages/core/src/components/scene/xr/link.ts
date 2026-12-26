import type { Vector3 } from 'three'
import { distance, type Point } from '@ci-avatar/engine/walk'
import { aimAt, director, sight } from '../../../services/stage'
import { HandTurn } from './handTurn'
import { Hold } from './hold'
import { Pointing } from './placing'

/** Shared by the scene and a session: when to stop the avatar, and how far it is turned by hand. */
export const hold = new Hold(director)
export const handTurn = new HandTurn(director)

/** What the page can ask of a running session. The session fills it in. */
export const headset = {
  /** Bring the visitor and the avatar face to face. */
  recenter: () => {}
}

/** Where the visitor's hands are in the world, metres, while a headset follows them. */
export const hands: Vector3[] = []

const less = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
/** Whether the visitor has asked for less motion. */
export const calm = () => !!less?.matches

const pointing = new Pointing()
/**
 * A hand is on this part of the floor, known by the number of its pointer. Held still there, away from the visitor's
 * own feet, it is what "over there" means. The thing that shows its name meanwhile is what "that" means.
 */
export function pointTo(spot: Point, thing?: string, hand?: number) {
  const held = distance(spot, sight.visitor) > 1 && pointing.hold(spot, performance.now(), hand)
  if (held) aimAt(thing ? { ...held, thing } : held)
}
