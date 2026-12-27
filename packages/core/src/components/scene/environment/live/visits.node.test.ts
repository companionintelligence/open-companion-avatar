import { it, expect, describe } from 'vitest'
import { visitStories, rivalFinales } from './visitStories'
import {
  freshVisit,
  finishVisit,
  pastVisits,
  visitRoutes,
  validVisit,
  visitCatchUp,
  visitStop,
  visitIdea,
  type VisitId,
  type VisitWay
} from './visits'
import { initialPlans } from './plans'

describe.each(Object.keys(visitStories) as VisitId[])('visits in %s', (source) => {
  const other = visitStories[source].to
  it('trades places across both work sites and both homes', () => {
    expect(visitRoutes(other)[1]).toBe(source)
    expect([0, 1, 2, 3].map((i) => visitStop(source, i))).toMatchObject([
      { host: source, visitor: other, away: false },
      { host: other, visitor: source, away: true },
      { host: source, visitor: other, away: true },
      { host: other, visitor: source, away: false }
    ])
  })
  it('uses local project history for the first invitation and pair history thereafter', () => {
    const plans = initialPlans()
    const log = freshVisit(100)
    plans.ties[0] = -2
    expect(visitIdea({ source, log }, plans)).toBe(2)
    plans.ties[0] = 2
    expect(visitIdea({ source, log }, plans)).toBe(1)
    const rivals = finishVisit(log, 2, 100)
    expect(visitIdea({ source, log: rivals }, plans)).toBe(2)
    expect(visitIdea({ source, log: finishVisit(rivals, 1, 102) }, plans)).toBe(1)
  })
  it('keeps the actual ending after a truce, a later rivalry or the history limit', () => {
    for (const way of [1, 2] as VisitWay[]) {
      let log = freshVisit(100)
      for (let n = 0; n < 3; n++) log = finishVisit(log, way, 101)
      const expected = way === 2 ? rivalFinales[source] : visitStories[source].stops[3]
      expect(visitStop(source, log.step, log.tie).stop).toBe(expected)
      for (let n = 3; n < 11; n++) {
        log = finishVisit(log, way === 2 ? 1 : 2, 101)
        expect(validVisit(log)).toBe(true)
        expect(pastVisits({ source, log }).find((v) => v.step === 3)?.stop).toBe(expected)
      }
      expect(log.history).toHaveLength(8)
    }
  })
  it('resolves skipped days once, including long gaps without crediting visitors', () => {
    let start = freshVisit(300)
    for (let k = 0; k < 11; k++) {
      start = finishVisit(start, k % 3 === 0 ? 1 : 2, 300)
      let slow = start
      for (let i = 1; i <= 16; i++) {
        const period = 300 + 3 * i
        slow = visitCatchUp({ source, log: slow }, period)
        const fast = visitCatchUp({ source, log: start }, period)
        expect(fast).toEqual(slow)
        expect(validVisit(fast)).toBe(true)
        expect(visitCatchUp({ source, log: fast }, period - 1)).toBe(fast)
        expect(pastVisits({ source, log: fast })[0].attended).toBe(false)
      }
    }
    const far = visitCatchUp({ source, log: start }, 300000000)
    expect(validVisit(far)).toBe(true)
    expect(far.history).toHaveLength(8)
    expect(pastVisits({ source, log: far }).every((v) => !v.attended)).toBe(true)
  })
})
it('rejects malformed histories and invented dialogue', () => {
  const good = finishVisit(freshVisit(101), 2, 105)
  expect(validVisit(good)).toBe(true)
  for (const edit of [
    { history: [] },
    { history: [3] },
    { tie: 2 },
    { step: 0 },
    { step: 1.1 },
    { at: -1 },
    { base: 2 },
    { words: 'untrusted' }
  ])
    expect(validVisit({ ...good, ...edit })).toBe(false)
})
