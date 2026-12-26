import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { director } from '../../../../../services/stage'
import type { Playing } from '../../../../../services/stage/loopSound'
import { sceneTime, sounds, still } from '../../levels'
import { makeClock } from './clock'

const frame = 1 / 60
/** Music that says where it is in its file, or nothing as long as nobody hears it. */
const music = (at: () => number | undefined) => sounds.set('lights', { at } as unknown as Playing)

const using = (on: boolean) => {
  if (on !== director.using.includes('lights')) director.using = on ? ['lights'] : []
}

describe("the light show's clock", () => {
  let clock: ReturnType<typeof makeClock>
  const run = (seconds: number, dt = frame) => {
    let now = 0
    for (let t = 0; t < seconds - 1e-6; t += dt) now = clock(dt)
    return now
  }
  beforeEach(() => {
    clock = makeClock('lights')
    using(true)
  })
  afterEach(() => {
    using(false)
    sounds.clear()
    still.value = 0
  })

  it('waits for its music and is on the beat from its first bar', () => {
    let heard: number | undefined
    music(() => heard)
    expect(run(1.5)).toBe(0)
    for (heard = 0; heard < 0.4; heard += frame) expect(clock(frame)).toBe(0)
    for (; heard < 10; heard += frame) expect(clock(frame)).toBeCloseTo(heard - 0.4, 1)
  })

  it('goes by the frames without music, and does not wait for ever for some that never comes', () => {
    expect(run(0.39)).toBe(0)
    expect(run(2)).toBeCloseTo(2, 1)
    using(false)
    clock(frame)
    using(true)
    music(() => undefined)
    expect(run(3.9)).toBe(0)
    expect(run(2)).toBeCloseTo(1.9, 1)
  })

  it('is where the music is again after a page that was hidden, and else follows it without a jump', () => {
    let heard = 0
    music(() => heard)
    const both = (seconds: number, drift = 1) => {
      let [now, most] = [clock(0), 0]
      for (let t = 0; t < seconds; t += frame) {
        heard += frame * drift
        const next = clock(frame)
        most = Math.max(most, Math.abs(next - now - frame))
        now = next
      }
      return { now, most }
    }
    both(5)
    // Its clock is a little faster than that of the page
    const { now, most } = both(20, 1.004)
    expect(now).toBeCloseTo(heard - 0.4, 1)
    expect(most).toBeLessThan(0.002)
    heard += 30
    expect(clock(0.1)).toBeCloseTo(heard - 0.4, 5)
  })

  it('goes on while the lamps go down, and starts over the next time', () => {
    const last = run(6)
    using(false)
    expect(run(1)).toBeCloseTo(last + 1, 1)
    using(true)
    expect(clock(frame)).toBe(0)
  })

  it('shows one moment for whoever asked for less motion', () => {
    still.value = 1
    expect(run(3)).toBe(sceneTime.value)
    expect(run(3)).toBe(sceneTime.value)
  })
})
