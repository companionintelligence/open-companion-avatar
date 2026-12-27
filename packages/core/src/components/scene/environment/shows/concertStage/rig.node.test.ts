import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hanging, makeRig, turning } from './rig'

const rig = makeRig()
/** How bright each lamp that turns is, so many beats into the show. */
const bright = (beats: number) => {
  rig.update(beats * 0.6, 1, 0, 0)
  return turning.map((_, i) => Math.hypot(...rig.tint.value.slice(i * 3, i * 3 + 3)))
}
/** How much brighter each has become from just before a beat to just after it. */
const rise = (beats: number) => {
  const before = bright(beats - 0.02)
  return bright(beats + 0.1).map((now, i) => now / before[i])
}
const overhead = hanging.map((_, i) => i)
const floor = turning.map((_, i) => i).slice(hanging.length)
const most = (rises: number[], lamps: number[]) => lamps.filter((i) => rises[i] > 1.6)

describe('the lamps in the light show', () => {
  it('answer the drums where the music has them', () => {
    const music = readFileSync(new URL('../../../../../../../../scripts/rooms/sounds/concert_stage.py', import.meta.url), 'utf8')
    // In sixteenths of a bar: a kick on the first beat and between the third and the fourth, a clap on the second and fourth.
    expect(music).toContain('else (0, 10) for bar in range(BARS)} | {22: (0,), 23: ()}')
    expect(music).toContain('for step in (4, 12):\n            if 2 <= bar < 23:')
    for (const bar of [3, 9, 17]) {
      expect(most(rise(bar * 4 + 1), overhead)).toEqual([0, 2, 4])
      expect(most(rise(bar * 4 + 3), overhead)).toEqual([1, 3, 5])
      expect(most(rise(bar * 4), floor)).toEqual([6, 8])
      expect(most(rise(bar * 4 + 2.5), floor)).toEqual([7, 9])
    }
  })

  it('wait overhead until the clap comes in, and rest in the last bar', () => {
    expect(most(rise(4 + 1), overhead)).toEqual([])
    for (const beat of [1, 2.5, 3]) expect(Math.max(...rise(23 * 4 + beat))).toBeLessThan(1.1)
  })

  it('flash no more than three times in any second', () => {
    const all = (seconds: number) => bright(seconds / 0.6).reduce((sum, one) => sum + one)
    const flashes: number[] = []
    let rising = false
    // Through both rounds of the music and into the next, a sixtieth of a second at a time.
    for (let at = 0.5; at < 65; at += 1 / 60) {
      const was = rising
      rising = all(at) > 1.02 * all(at - 1 / 60)
      if (rising && !was) flashes.push(at)
    }
    expect(flashes.length).toBeGreaterThan(80)
    const within = flashes.map((from) => flashes.filter((at) => at >= from && at < from + 1).length)
    expect(Math.max(...within)).toBeLessThanOrEqual(3)
  })
})
