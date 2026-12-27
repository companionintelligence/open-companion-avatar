import type { IUniform } from 'three'
import type { Playing } from '../../../services/stage/loopSound'
import type { Effect } from './scenes/sceneSpec'

/**
 * How strongly each thing of a scene is on: 0 is off, 1 is on, and a flame goes a little over and under. It is worked
 * out here once a frame. The shaders of fire, smoke and sky read `levelOf`. The lamps on the avatar and the light on the
 * walls read `lightOf`. Both are the same number, so all move as one, unless the light of a thing begins later
 * (`lightFrom`).
 *
 * They are uniforms: a shader takes `levelOf('fire')` once, and needs no code of its own that runs every frame.
 */
const levels = new Map<string, IUniform<number>>()
const lights = new Map<string, IUniform<number>>()
const ages = new Map<string, IUniform<number>>()
/** How far each has got from off to on, before it is eased. */
const progress = new Map<string, number>()
const lit = new Set<string>()

const kept = (map: Map<string, IUniform<number>>, id: string, value: number) => {
  const uniform = map.get(id) ?? { value }
  map.set(id, uniform)
  return uniform
}

/** Seconds, for whatever moves by itself. It stands still for a visitor who asked for less motion. */
export const sceneTime: IUniform<number> = { value: 0 }
/**
 * 1 for a visitor who asked for less motion, else 0. A level runs for them too, so whatever a level moves has to ask: a
 * curtain of light that climbs the sky as it is lit is then in its place from the start, and only its light comes.
 */
export const still: IUniform<number> = { value: 0 }
/** What is heard of the things that are on, for a show that keeps time with its music. */
export const sounds = new Map<string, Playing>()
/** The moment it stands still at: well into every loop, so that smoke and flames are up. */
const stillAt = 8
/** An age at which every opening and every burst is over. */
export const settled = 1e4

/** How strongly a thing is on. */
export const levelOf = (id: string): IUniform<number> => kept(levels, id, 0)
/** How strongly it lights what is around it: the same number, unless its light begins later than the thing itself. */
export const lightOf = (id: string): IUniform<number> => kept(lights, id, 0)
/** Seconds since a thing was switched on or off, for what happens once: a door that opens, sparks that fly. */
export const ageOf = (id: string): IUniform<number> => kept(ages, id, settled)

/** A flame's light: three slow waves that never fall into step. A tenth up and down when `amount` is 0.1. */
export const waver = (time: number, amount: number): number =>
  1 +
  amount *
    (0.5 * Math.sin(time * 6.1 + 1.3 * Math.sin(time * 1.7)) +
      0.3 * Math.sin(time * 11.3 + 2.1 * Math.sin(time * 2.3)) +
      0.2 * Math.sin(time * 17.9 + 0.7))

const usual = 0.6
/** Sets off gently and settles gently. */
const ease = (p: number) => p * p * (3 - 2 * p)

/** Moves every level on by `dt` seconds. `using` holds what is on, and `calm` is a visitor's wish for less motion. */
export function tickLevels(
  effects: Readonly<Record<string, Effect>>,
  using: readonly string[],
  time: number,
  dt: number,
  calm: boolean
): void {
  sceneTime.value = calm ? stillAt : time
  still.value = calm ? 1 : 0
  for (const [id, effect] of Object.entries(effects)) {
    const { rise = usual, fall = usual, rest = 0, flicker = 0, lightFrom = 0, unless } = effect
    const on = using.includes(id)
    const age = ageOf(id)
    if (on !== lit.has(id)) {
      if (on) lit.add(id)
      else lit.delete(id)
      age.value = 0
    } else age.value += dt
    if (calm) age.value = settled
    const way = on ? dt / rise : -dt / fall
    const p = Math.min(1, Math.max(0, (progress.get(id) ?? 0) + way))
    progress.set(id, p)
    const room = unless ? Math.max(0, 1 - levelOf(unless).value) : 1
    const strength = (share: number) => (rest + (1 - rest) * ease(share)) * room * (calm ? 1 : waver(time, flicker))
    levelOf(id).value = strength(p)
    lightOf(id).value = strength(Math.max(0, p - lightFrom) / (1 - lightFrom))
  }
}

/** A scene that opens: what is on in it is fully on, and nothing has just happened. */
export function resetLevels(effects: Readonly<Record<string, Effect>>, using: readonly string[]): void {
  for (const [id, { rest = 0, unless }] of Object.entries(effects)) {
    const on = using.includes(id)
    if (on) lit.add(id)
    else lit.delete(id)
    progress.set(id, on ? 1 : 0)
    levelOf(id).value = lightOf(id).value = unless && using.includes(unless) ? 0 : on ? 1 : rest
    ageOf(id).value = settled
  }
}
