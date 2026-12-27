import { director } from '../../../../../services/stage'
import { sceneTime, sounds, still } from '../../levels'

/** Where the first beat is in the file of the music, seconds. The same as `FIRST` in its script. */
const firstBeat = 0.4
/** How long the show waits for its music to load, seconds. After that it begins without. */
const patience = 4
/** When it is further off than this it goes to where the music is in one step, and not little by little. */
const apart = 0.15

/**
 * The time of a show, in seconds from its first bar. Its music sets it: that takes a moment to load, and plays on while
 * the visitor looks at another page. Without music the show goes by the frames. It goes on as it is switched off, so
 * that nothing jumps while the lamps go down.
 */
export function makeClock(id: string): (dt: number) => number {
  let now = 0
  let waited = 0
  let on = false
  return (dt) => {
    const was = on
    on = director.using.includes(id)
    if (on && !was) now = waited = 0
    // One that stands still shows a moment of its first figure.
    if (still.value) return sceneTime.value
    const music = on ? sounds.get(id) : undefined
    const at = music?.at()
    if (at === undefined && on && now === 0 && (waited += dt) < (music ? patience : firstBeat)) return 0
    if (at !== undefined && at < firstBeat) return (now = 0)
    now += Math.min(dt, 0.1)
    if (at === undefined) return now
    const off = at - firstBeat - now
    return (now += Math.abs(off) > apart ? off : off * Math.min(1, 3 * dt))
  }
}
