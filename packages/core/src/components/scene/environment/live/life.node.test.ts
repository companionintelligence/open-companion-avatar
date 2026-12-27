import { describe, expect, it } from 'vitest'
import { SCENES } from '../scenes'
import { hasJourney } from './episodes'
import { lifeStories } from './lifeStories'
import {
  ally,
  catchUp,
  chooseProject,
  connection,
  edge,
  lendHand,
  newLife,
  periodAt,
  projects,
  phaseOf,
  reflectDecision,
  reportLine,
  residents,
  validLife,
  type Life
} from './life'

describe('the local story day', () => {
  it.each([
    [4, 59, -1, 2],
    [5, 0, 0, 0],
    [11, 59, 0, 0],
    [12, 0, 1, 1],
    [17, 59, 1, 1],
    [18, 0, 2, 2],
    [23, 59, 2, 2]
  ])('starts the right routine at %i:%i', (hour, minute, offset, phase) => {
    const morning = periodAt(new Date(2026, 3, 17, 5))
    const current = periodAt(new Date(2026, 3, 17, hour, minute))
    expect(current).toBe(morning + offset)
    expect(phaseOf(newLife(current))).toBe(phase)
  })

  it.each([
    [2026, 11, 31],
    [2024, 1, 29],
    [2026, 2, 7],
    [2026, 9, 31]
  ])('keeps one evening through midnight at %i/%i/%i', (year, month, day) => {
    const dusk = periodAt(new Date(year, month, day, 18))
    expect(periodAt(new Date(year, month, day + 1, 0))).toBe(dusk)
    expect(periodAt(new Date(year, month, day + 1, 4, 59, 59))).toBe(dusk)
    expect(periodAt(new Date(year, month, day + 1, 5))).toBe(dusk + 1)
  })

  it('does not roll the story back or advance twice when reopening the same period', () => {
    const now = lendHand(newLife(16), 1)
    expect(catchUp(now, 15)).toBe(now)
    expect(catchUp(now, 16)).toBe(now)
    const next = catchUp(now, 17)
    expect(catchUp(next, 17)).toBe(next)
    expect(next.recent).toEqual([])
    expect(next.news).toEqual([{ owner: 1, kind: 'help' }])
  })
})

describe('projects and relationships', () => {
  it.each([
    ['home', 0, 0, 0],
    ['home', 1, 1, 0],
    ['route', 0, 0, 0],
    ['route', 1, 1, 0],
    ['plan', 0, 0, 1],
    ['plan', 1, 1, 2],
    ['field', 0, 0, 1],
    ['field', 1, 1, 2],
    ['guest', 0, 2, 1],
    ['guest', 1, 2, 2]
  ] as const)('assigns a %s choice %i to the right actor and pair', (kind, choice, actor, pair) => {
    const base = newLife(6)
    const changed = reflectDecision(base, kind, choice)
    expect(changed.trust).toEqual(residents.map((r) => Number(r === actor)))
    expect(changed.bonds).toEqual(residents.map((r) => Number(r === pair)))
    expect(changed.initiator).toBe(actor)
    expect(changed.work).toEqual([0, 0, 0])
    expect(base).toEqual(newLife(6))
    expect(newLife(6, { [kind]: choice, latest: kind })).toEqual(changed)
  })

  it('uses only the last confirmed choice when migrating an older save', () => {
    expect(newLife(6, { home: 1, route: 0, plan: 0, guest: 0, latest: 'home' })).toEqual(
      reflectDecision(newLife(6), 'home', 1)
    )
    expect(newLife(6, { home: 1 })).toEqual(newLife(6))
  })

  it('shares one bond per pair and favours the closest partner on site', () => {
    expect([edge(0, 1), edge(0, 2), edge(1, 2)]).toEqual([0, 1, 2])
    for (const actor of residents)
      for (const partner of residents.filter((other) => other !== actor))
        expect(edge(actor, partner)).toBe(edge(partner, actor))
    const close = reflectDecision(newLife(6), 'guest', 1)
    expect(ally(close, 1, true)).toBe(2)
    expect(ally(close, 2, true)).toBe(1)
    expect(ally(close, 1, false)).toBe(0)
  })

  it('unlocks stronger connections at milestones and caps repeated assistance', () => {
    expect(Array.from({ length: 10 }, (_, n) => connection(n))).toEqual([0, 1, 2, 2, 2, 3, 3, 3, 3, 3])
    let state = newLife(6)
    for (let i = 0; i < 20; i++) {
      state = catchUp(lendHand(state, 0, 2), state.period + 1)
      expect(validLife(state)).toBe(true)
    }
    expect(state.trust).toEqual([9, 0, 0])
    expect(state.bonds).toEqual([0, 9, 0])
    expect(state.news).toEqual([
      { owner: 0, partner: 2, kind: 'team', follow: true },
      { owner: 0, partner: 2, kind: 'team' }
    ])
  })

  it('defers without credit and cycles only through available, unfinished requests', () => {
    const initial = reflectDecision(newLife(6), 'guest', 0)
    expect(chooseProject(initial, true)).toBe(2)
    expect(chooseProject(initial, false)).toBe(0)
    const deferred = { ...initial, deferred: 1 }
    expect(chooseProject(deferred, false)).toBe(1)
    const other = lendHand(deferred, 1)
    expect(chooseProject(other, false)).toBeUndefined()
    expect(chooseProject(other, true)).toBe(2)
    const resumed = lendHand(other, 0)
    expect(resumed.deferred).toBe(0)
    const complete = lendHand(resumed, 2)
    expect(chooseProject(complete, true)).toBeUndefined()
    const tomorrow = catchUp(complete, complete.period + 1)
    expect(tomorrow.helped).toBe(0)
    expect(tomorrow.deferred).toBe(0)
    expect(chooseProject(tomorrow, false)).toBeDefined()
  })

  it('gives a joint effort one step per actor and solo help two, once per period', () => {
    const initial = newLife(10)
    expect(lendHand(initial, 1, 1)).toBe(initial)
    const solo = lendHand(initial, 1)
    expect(solo.work).toEqual([0, 2, 0])
    expect(solo.bonds).toEqual([0, 0, 0])
    expect(lendHand(solo, 1, 2)).toBe(solo)
    const team = lendHand(solo, 2, 1)
    expect(team.work).toEqual([0, 3, 1])
    expect(team.trust).toEqual([0, 1, 1])
    expect(team.bonds).toEqual([0, 0, 1])
    expect(lendHand(team, 2)).toBe(team)
    expect(initial).toEqual(newLife(10))
  })
})

describe('between visits', () => {
  it('advances work without claiming visitor credit, then unlocks a breakthrough', () => {
    const start = newLife(12)
    const first = catchUp(start, 13)
    expect(first.work).toEqual([1, 1, 1])
    expect(first.news).toEqual([{ owner: 0, kind: 'practice' }])
    const third = catchUp(start, 15)
    expect(third.work).toEqual([3, 3, 3])
    expect(third.news[0]).toMatchObject({ kind: 'breakthrough', owner: 0 })
    expect(third.bonds).toEqual([1, 0, 0])
    expect(third.trust).toEqual(start.trust)
    expect(catchUp(third, 16).work).toEqual([0, 0, 0])
    expect(start).toEqual(newLife(12))
  })

  it('brings a close collaborator into the next development even on a new project', () => {
    const state = reflectDecision(reflectDecision(newLife(0), 'field', 1), 'guest', 1)
    const returned = catchUp(state, 1)
    expect(returned.news[0]).toEqual({ kind: 'breakthrough', owner: 2, partner: 1 })
    expect(returned.bonds).toEqual([0, 0, 3])
    expect(returned.trust).toEqual([0, 1, 1])
  })

  it('keeps every completed request in order across a long absence and bounds the journal', () => {
    let state = newLife(100)
    for (let i = 0; i < 8; i++) state = catchUp(state, state.period + 1)
    const all = lendHand(lendHand(lendHand(state, 2, 0), 1), 0, 1)
    const recent = [
      { owner: 0, partner: 1, kind: 'team' },
      { owner: 1, kind: 'help' },
      { owner: 2, partner: 0, kind: 'team' }
    ]
    expect(all.recent).toEqual(recent)
    expect(validLife(all)).toBe(true)
    const returned = catchUp(all, all.period + 1_000_001)
    expect(returned.news.slice(0, 3)).toEqual(recent)
    expect(returned.news).toHaveLength(4)
    expect(returned.recent).toEqual([])
    expect(returned.work).toEqual([0, 0, 0])
    expect(returned.established).toBe(7)
    expect(returned.trust).toEqual(all.trust)
    expect(returned.helped).toBe(0)
    expect(validLife(returned)).toBe(true)
    expect(all.recent).toEqual(recent)
  })

  describe.each(SCENES.filter(hasJourney))('$label news', ({ id }) => {
    it.each(residents)('reports the right actor’s discoveries and confirmed follow-ups for resident %i', (owner) => {
      const ambition = lifeStories[id][owner]
      const partner = owner === 2 ? 0 : 2
      const line = (state: Life, period = 31) => reportLine(id, catchUp(state, period).news[0])
      const start = { ...newLife(30), initiator: owner }
      expect(line(start)).toBe(ambition.discovery)
      expect(line(lendHand(start, owner))).toBe(ambition.later)
      expect(line(lendHand(start, owner, partner))).toBe(ambition.together)
      expect(line(start, 33)).toBe(ambition.together)
      const helped = lendHand(start, owner)
      expect(projects(id, helped)[owner]).toEqual(ambition)
      const next = catchUp(helped, 31)
      const second = projects(id, next)[owner]
      expect(second.goal).not.toBe(ambition.goal)
      expect(second.request).not.toBe(ambition.request)
      expect(projects(id, next)[partner]).toEqual(lifeStories[id][partner])
      expect(line(lendHand(next, owner), 32)).toBe(second.later)
      expect(line(lendHand(next, owner, partner), 32)).toBe(second.together)
      expect(validLife(catchUp(lendHand(next, owner), 32))).toBe(true)
    })
  })
})

describe('checkpoint and hosted packet validation', () => {
  const base = newLife(10)
  const helped = lendHand(base, 0, 1)
  const bad = (value: unknown) => expect(validLife(value as Life)).toBe(false)
  it('accepts a compact round trip with all three decisions, then a period change', () => {
    const state = lendHand(lendHand(helped, 1), 2, 1)
    for (const valid of [base, helped, state, catchUp(state, 11)]) {
      expect(validLife(JSON.parse(JSON.stringify(valid)))).toBe(true)
    }
  })
  it('rejects out of range counters, incomplete saves and extra fields', () => {
    for (const value of [
      undefined,
      null,
      {},
      [],
      { ...base, period: NaN },
      { ...base, period: 300000001 },
      { ...base, period: -1 },
      { ...base, period: 2.5 },
      { ...base, initiator: 3 },
      { ...base, work: [0, 1, 4] },
      { ...base, bonds: [9, 10, 9] },
      { ...base, trust: [1, -1, 1] },
      { ...base, work: [1, '2', 3] },
      { ...base, bonds: [0, 0] },
      { ...base, trust: [0, 0, 0, 0] },
      { ...base, helped: 8 },
      { ...base, established: 8 },
      { ...base, established: 1 },
      { ...helped, recent: [{ owner: 0, kind: 'help', follow: true }] },
      { ...base, deferred: 8 },
      { ...base, news: null },
      { ...base, extra: 'unexpected text' }
    ])
      bad(value)
  })
  it('checks one recent help or team event for each assisted owner and no deferred overlap', () => {
    bad({ ...helped, deferred: 1 })
    bad({ ...helped, helped: 0 })
    bad({ ...helped, helped: 7 })
    bad({ ...helped, recent: undefined })
    bad({ ...helped, recent: [...helped.recent, ...helped.recent] })
    bad({ ...helped, recent: [{ owner: 0, kind: 'practice' }] })
    bad({ ...helped, recent: [{ owner: 0, kind: 'breakthrough', partner: 1 }] })
    bad({ ...base, recent: Array(4).fill({ kind: 'help', owner: 0 }) })
  })
  it('rejects invented actions, speech and impossible partners in a journal', () => {
    for (const event of [
      null,
      { kind: 'other', owner: 0 },
      { kind: 'help', owner: 3 },
      { kind: 'practice', owner: 1, partner: 0 },
      { kind: 'team', owner: 2, partner: 2 },
      { kind: 'team', owner: 2 },
      { kind: 'breakthrough', owner: 1, partner: 3 },
      { kind: 'team', owner: 0, partner: 1, text: 'untrusted text' }
    ]) {
      bad({ ...base, news: [event] })
      bad({ ...helped, recent: [event] })
    }
    bad({ ...base, news: Array(5).fill({ kind: 'practice', owner: 1 }) })
  })
})
