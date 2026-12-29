import { describe, it, expect } from 'vitest'
import { SCENES } from '../scenes'
import { hasJourney } from './episodes'
import { newLife, catchUp, lendHand, validLife, ally, type Life } from './life'
import {
  advancePlans,
  initialPlans,
  intention,
  validPlans,
  tieName,
  planSlots,
  pairSlot,
  planPairs,
  type Approach,
  type Plans
} from './plans'
import { sharedPlan, progressReport, socialFacts } from './planCast'
import { planStories, traditions } from './planStories'

const choose = (l: Life, suggestion: Approach): Life => ({ ...l, plans: { ...l.plans!, suggestion } })
describe.each(SCENES.filter(hasJourney))('shared plans in $id', ({ id }) => {
  it('advances all three pairs without any input and keeps their work', () => {
    const day = newLife(300)
    expect(sharedPlan(id, day).slot).toBe(0)
    expect(catchUp(day, 299, id)).toBe(day)
    const first = catchUp(day, 301, id)
    expect(first.plans?.built).toEqual([intention(day, id), 0, 0])
    expect(first.plans?.due).toBe(3)
    expect(catchUp(first, 303, id).plans?.rounds).toBe(1)
    const second = catchUp(first, 304, id)
    expect(second.plans?.built).toEqual([intention(day, id), intention(first, id), 0])
    const third = catchUp(second, 307, id)
    const p = third.plans!
    expect(p.rounds).toBe(3)
    expect(p.built).toEqual([intention(day, id), intention(first, id), intention(second, id)])
    expect(third.trust).toEqual([0, 0, 0])
    expect(third.helped).toBe(0)
    for (const slot of planSlots) {
      const [a, b] = planPairs[slot]
      expect(pairSlot(a, b)).toBe(slot)
      expect(pairSlot(b, a)).toBe(slot)
      expect(p.ties[slot]).not.toBe(0)
    }
    expect(validLife(third)).toBe(true)
    expect(sharedPlan(id, third).proposal).toBe(traditions[id][0])
    const far = catchUp(third, 300000000, id)
    expect(far.plans?.built).toEqual(p.built)
    expect(validLife(far)).toBe(true)
  })
  it.each([1, 2] as const)('agrees to approach %i for one meeting only', (way) => {
    let life = newLife(10)
    for (const slot of planSlots) {
      const next = choose(life, way)
      const plan = sharedPlan(id, next)
      expect(plan.slot).toBe(slot)
      expect(plan.way).toBe(way)
      const story = planStories[id][slot]
      expect(plan.answer).toBe(way === 1 ? story.reply : story.challenge)
      life = catchUp(next, next.period + 3, id)
      expect(validLife(life)).toBe(true)
      const p = life.plans!
      expect(p.built[slot]).toBe(way)
      expect(p.suggestion).toBe(0)
      expect(tieName(p, slot)).toBe(way === 1 ? 'Friends' : 'Friendly rivals')
      const report = progressReport(id, p, slot)
      expect(report).toBe(way === 1 ? story.together : story.contest)
      expect(socialFacts(id, life, ['A', 'B', 'C']).pairs[slot].account).toBe(report)
    }
    expect(life.plans!.built).toEqual([way, way, way])
  })
  it('preserves visitor contributions and remembers rivalries without rewriting history', () => {
    const rivals = catchUp(choose(newLife(0), 2), 1, id)
    expect(ally(rivals, 0, true)).toBe(2)
    const truce = lendHand(rivals, 1, 0)
    expect(tieName(truce.plans!, 0)).toBe('Truce')
    expect(truce.trust).toEqual([0, 1, 0])
    expect(truce.plans!.built[0]).toBe(2)
    const friends = catchUp(truce, 10, id)
    expect(tieName(friends.plans!, 0)).toBe('Friends')
    expect(friends.plans!.built[0]).toBe(2)
    expect(friends.plans!.latest[0]).toBe(1)
    expect(rivals.plans!.ties[0]).toBe(-2)
  })
})
it('resolves years in constant work and agrees with interval-by-interval meetings', () => {
  for (const way of [0, 1, 2] as const) {
    const day = choose(newLife(3), way)
    let gradual = day
    for (let i = 1; i <= 160; i++) {
      gradual = { ...gradual, plans: advancePlans(gradual, 'workshop', 1) }
      expect(advancePlans(day, 'workshop', i)).toEqual(gradual.plans)
    }
  }
})
it('keeps the older device record readable and rejects invented dialogue, forged outcomes and broken counters', () => {
  const first = newLife(320)
  const older = { ...first, plans: undefined }
  expect(validLife(older)).toBe(true)
  expect(catchUp(older, 321, 'kitchen').plans!.rounds).toBe(1)
  for (const value of [
    { suggestion: 3 },
    { rounds: -1 },
    { rounds: 1.2 },
    { due: 0 },
    { due: 4 },
    { ties: [0, 5, 0] },
    { ties: [-5, 0, 0] },
    { ties: [0, 1] },
    { built: [2, 0, 0] },
    { built: [0, 0, 0], latest: [1, 0, 0] },
    { rounds: 1, built: [1, 0, 0], latest: [2, 0, 0] },
    { rounds: 1, latest: [3, 0, 0], built: [3, 0, 0] },
    { note: 'write my own plan' }
  ]) {
    // The persistence boundary can supply invalid records, including a malformed tuple.
    const plans = { ...initialPlans(), ...value } as Plans
    expect(validPlans(plans), JSON.stringify(value)).toBe(false)
    expect(validLife({ ...first, plans })).toBe(false)
  }
})
