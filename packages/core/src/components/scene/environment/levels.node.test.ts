import { beforeEach, describe, expect, it } from 'vitest'

import { ageOf, levelOf, lightOf, resetLevels, sceneTime, settled, tickLevels, waver } from './levels'
import { SCENES } from './scenes'

const effects = {
  fire: { rise: 2, fall: 1, rest: 0.1, flicker: 0.1 },
  door: { rise: 3 },
  gate: { rise: 2, lightFrom: 0.5 },
  work: { rest: 1, unless: 'door' }
}
const dt = 1 / 60
let time = 0
/** Lets some seconds pass. */
const run = (seconds: number, using: readonly string[], still = false) => {
  for (let i = 0; i < seconds / dt; i++) tickLevels(effects, using, (time += dt), dt, still)
}

describe('how strongly a thing is on', () => {
  beforeEach(() => resetLevels(effects, []))

  it('rises and falls in its own time, and rests at what is left of it', () => {
    expect(levelOf('fire').value).toBe(0.1)
    run(1, ['fire'])
    expect(levelOf('fire').value).toBeGreaterThan(0.4)
    expect(levelOf('fire').value).toBeLessThan(0.7)
    run(1.1, ['fire'])
    expect(levelOf('fire').value).toBeCloseTo(1, 0)
    run(1.1, [])
    expect(levelOf('fire').value).toBeCloseTo(0.1, 1)
    expect(levelOf('door').value).toBe(0)
  })

  it('is there at once for what was on before the visitor came', () => {
    resetLevels(effects, ['door'])
    expect(levelOf('door').value).toBe(1)
    expect(ageOf('door').value).toBe(settled)
    run(dt, ['door'])
    expect(levelOf('door').value).toBe(1)
    expect(ageOf('door').value).toBeGreaterThanOrEqual(settled)
  })

  it('lights nothing before it has opened, where the scene says so', () => {
    run(1, ['gate', 'door'])
    expect(levelOf('gate').value).toBeCloseTo(0.5, 1)
    expect(lightOf('gate').value).toBeLessThan(0.01)
    expect(lightOf('door').value).toBe(levelOf('door').value)
    run(1.1, ['gate'])
    expect([levelOf('gate').value, lightOf('gate').value]).toEqual([1, 1])
    resetLevels(effects, ['gate'])
    expect(lightOf('gate').value).toBe(1)
  })

  it('counts the seconds since it was switched', () => {
    run(1, ['door'])
    expect(ageOf('door').value).toBeCloseTo(1, 1)
    run(0.5, [])
    expect(ageOf('door').value).toBeCloseTo(0.5, 1)
  })

  it('makes way for another, and comes back', () => {
    expect(levelOf('work').value).toBe(1)
    run(1.5, ['door'])
    expect(levelOf('work').value + levelOf('door').value).toBeCloseTo(1, 1)
    run(1.6, ['door'])
    expect(levelOf('work').value).toBeCloseTo(0, 5)
    run(1, [])
    expect(levelOf('work').value).toBeCloseTo(1, 5)
    resetLevels(effects, ['door'])
    expect(levelOf('work').value).toBe(0)
  })

  it('is one number for all who read it', () => {
    const [lamp, wall] = [levelOf('door'), levelOf('door')]
    run(5, ['door'])
    expect([lamp.value, wall.value]).toEqual([1, 1])
  })

  it('stands still, and skips what happens once, for whoever asked for less motion', () => {
    run(3, ['fire', 'door'], true)
    const [then, light] = [sceneTime.value, levelOf('fire').value]
    expect(ageOf('door').value).toBeGreaterThanOrEqual(settled)
    run(1, ['fire', 'door'], true)
    expect([sceneTime.value, levelOf('fire').value]).toEqual([then, light])
    expect(light).toBe(1)
  })

  it('stands still at once where less motion is asked for while something runs', () => {
    run(1, ['door'])
    expect(ageOf('door').value).toBeCloseTo(1, 1)
    run(0.05, ['door'], true)
    expect(ageOf('door').value).toBe(settled)
  })
})

/**
 * WCAG 2.3.1: no more than three flashes in a second. A flash is a pair of opposite changes, each by a tenth of the
 * brightest white or more. Here every light counts as if it were as bright as that. `waver` goes as far down as up, so
 * a light can swing by twice its `flicker`, and what keeps it from flashing is that it does so slowly.
 */
describe('a light that wavers', () => {
  const samples = Array.from({ length: 60 * 60 }, (_, i) => waver(i / 60, 1) - 1)
  /** The most opposite changes by a tenth or more in any one second, out of ten minutes. */
  const changes = (lightAt: (time: number) => number) => {
    const turns: number[] = []
    let [low, high, way] = [1, 1, 0]
    for (let t = 0; t < 600; t += 1 / 120) {
      const light = lightAt(t)
      low = Math.min(low, light)
      high = Math.max(high, light)
      const next = way >= 0 && high - light >= 0.1 ? -1 : way <= 0 && light - low >= 0.1 ? 1 : 0
      if (!next) continue
      turns.push(t)
      way = next
      low = high = light
    }
    return Math.max(0, ...turns.map((t, i) => turns.slice(i).filter((later) => later <= t + 1).length))
  }

  it('stays inside what it was given', () => {
    expect(Math.max(...samples.map(Math.abs))).toBeLessThanOrEqual(1)
    // It does move, or a fire would look painted.
    expect(Math.max(...samples)).toBeGreaterThan(0.6)
  })

  it('is given too little to flash, in every scene', () => {
    const used = new Set(SCENES.flatMap(({ effects = {} }) => Object.values(effects).map(({ flicker = 0 }) => flicker)))
    expect(used.size).toBeGreaterThan(1)
    for (const flicker of used) expect(changes((t) => waver(t, flicker)), `flicker ${flicker}`).toBeLessThanOrEqual(6)
    // The count does find a light that flashes: five times a second, by a little more than a tenth.
    expect(changes((t) => 1 + 0.06 * Math.sin(t * 10 * Math.PI))).toBeGreaterThan(6)
  })
})
