import { describe, expect, it, vi } from 'vitest'
import { distance, free } from '@ci-avatar/engine/walk'
import { episodes, fieldScene } from './episodes'
import { exchangeStories } from './exchangeStories'
import { planWork, workMotion, gates } from './exchangeMotion'
import { playExchange, workSite } from './exchangePlay'
import { companionWalk } from './performance'
import { guestMotion } from './guestMotion'
import { exchangeHandle, exchangeInside, exchangeTop } from './exchangeKit'

const ids = Object.keys(episodes) as (keyof typeof episodes)[]
const gap = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((v, i) => v - b[i]))

describe.each(ids)('%s | at the workbench', (id) => {
  const scene = fieldScene(id),
    story = exchangeStories[id]
  const { start, floor, things } = scene.stage
  const table = things.find((t) => t.id === 'guest')!
  const site = workSite(table.at[0])
  it('reserves the cabinet and leaves access to every other objective', () => {
    expect(free(site, floor)).toBe(false)
    for (const t of things) expect(free(t.stand!, floor), t.id).toBe(true)
  })
  it('walks in from the cast marks and returns without jumping or walking through furniture', () => {
    const partner = companionWalk(floor, start, 1)!(start, 0)
    const { mark: guest } = guestMotion(table.at, id)(0, start, partner, false, false)
    for (const scale of [0.82, 1, 1.18]) {
      const plan = planWork(story, floor, table.at, [partner, guest], scale, [start])
      expect(plan, 'scale ' + scale).toBeDefined()
      if (!plan) continue
      const from = plan.sample(0),
        end = plan.sample(plan.duration)
      for (const [i, p] of [partner, guest].entries()) {
        expect(distance(from.actors[i].mark, p)).toBeLessThan(0.001)
        expect(distance(end.actors[i].mark, p)).toBeLessThan(0.001)
      }
      let last = from
      let nearest = Infinity,
        maxStep = 0,
        closest = Infinity
      for (let i = 1; i < plan.duration * 30; i++) {
        const frame = plan.sample(i / 30)
        nearest = Math.min(nearest, distance(frame.actors[0].mark, frame.actors[1].mark))
        for (const [j, actor] of frame.actors.entries()) {
          maxStep = Math.max(maxStep, distance(actor.mark, last.actors[j].mark))
          closest = Math.min(closest, distance(actor.mark, site) / scale)
        }
        last = frame
      }
      expect(maxStep).toBeLessThan(0.095)
      expect(closest).toBeGreaterThan(0.419)
      expect(nearest).toBeGreaterThan(0.52)
    }
  })
  it('keeps each contact until the next grip or support is established', () => {
    const holders = new Set<string>()
    let previous = exchangeInside
    for (let i = 0; i <= gates[3] * 30; i++) {
      const frame = workMotion(story, i / 30)
      const [a, b] = frame.actors.map((w) => w.hand!)
      holders.add(frame.holder)
      expect(gap(frame.item, previous)).toBeLessThan(0.036)
      previous = [...frame.item]
      if (frame.holder === 'partner' || frame.holder === 'both') {
        expect(a.weight).toBe(1)
        expect(gap(a.target, frame.item)).toBeLessThan(0.06)
      }
      if (frame.holder === 'guest' || frame.holder === 'both') {
        expect(b.weight).toBe(1)
        expect(gap(b.target, frame.item)).toBeLessThan(0.06)
      }
      if (frame.opening > 0 && frame.opening < 1) {
        const cue = frame.phase === 'open' ? a : b
        expect(cue.gesture).toBe('Handle')
        expect(cue.grip).toBe(1)
        expect(cue.target).toEqual(exchangeHandle(frame.opening))
      }
    }
    expect([...holders]).toEqual(['shelf', 'partner', 'both', 'guest', 'top'])
    expect(previous).toEqual(exchangeTop)
  })
})
it('interrupts a long line and never queues a second voice or a success after leaving', async () => {
  const controller = new AbortController()
  const lines = vi.fn(async () => {})
  const { run, done } = playExchange(exchangeStories.kitchen, controller.signal, vi.fn(), lines)
  run.move('walk')
  run.move('open')
  run.move('open')
  expect(lines).toHaveBeenCalledTimes(1)
  expect(run.talking).toBe(true)
  controller.abort()
  run.move('pair')
  run.finish(true)
  expect(lines).toHaveBeenCalledTimes(1)
  expect(await done).toBe(false)
})
