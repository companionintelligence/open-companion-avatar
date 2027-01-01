import { readContinuity, clearContinuity, setContinuity } from './continuity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StageEvent } from '@ci-avatar/engine/walk'
import type { AgentService, StageStatus } from '@ci-avatar/core'
import { SCENES } from '../../../../packages/core/src/components/scene/environment/scenes'
import { castFor, hasJourney, recall } from '../../../../packages/core/src/components/scene/environment/live/sceneCast'
import { Ensemble, type Display } from './ensemble'
import { browserReady, source, studioHere, type Engine } from './inference'

let owner: string | null = null
let deliver: (event: StageEvent) => void
const stage = vi.hoisted(() => ({ get: vi.fn(), direct: vi.fn(), spoken: vi.fn(), unsubscribe: vi.fn() }))

vi.mock('@ci-avatar/core', async () => ({
  ...(await import('../../../../packages/core/src/components/scene/environment/live/sceneCast')),
  onStageEvent: (cb: typeof deliver) => {
    deliver = cb
    return stage.unsubscribe
  },
  direct: stage.direct,
  StageState: { get: stage.get },
  conversationOwner: () => owner,
  resumeAudioGraph: vi.fn()
}))
vi.mock('./speech', () => ({ perform: stage.spoken, delay: vi.fn() }))

const kitchen = SCENES.filter(hasJourney).find((s) => s.id === 'kitchen')!
const cast = castFor(kitchen.id)!
const response = (action = 'talk') => ({
  choices: [
    { message: { content: JSON.stringify({ action, lead: 'Shall we share these?', reply: 'I can split them.' }) } }
  ]
})
const create = vi.fn()
const interruptGenerate = vi.fn()
const model = { chat: { completions: { create } }, interruptGenerate } as unknown as Engine
const local = { ready: true, busy: false, using: [], gesturing: false, seated: false } as unknown as StageStatus
let last: Display
let company: Ensemble

function open(engine: Engine = model, remembered = false) {
  return new Ensemble(
    kitchen,
    cast,
    {} as AgentService,
    engine,
    (s) => {
      last = s
    },
    false,
    remembered
  )
}
beforeEach(() => {
  owner = null
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('location', { hostname: 'opencompanion.org' })
  vi.stubGlobal('fetch', vi.fn())
  vi.stubGlobal('document', { hidden: false, querySelector: () => ({}) })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const values = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => values.set(k, v),
    removeItem: (k: string) => values.delete(k)
  })
  // A separate browser store survives a tab reset.
  const device = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => device.get(k) ?? null,
    setItem: (k: string, v: string) => device.set(k, v),
    removeItem: (k: string) => device.delete(k)
  })
  stage.get.mockReturnValue(local)
  stage.direct.mockReturnValue(true)
  create.mockResolvedValue(response())
  company = open()
})
afterEach(() => {
  company.close()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

describe('live cast session', () => {
  it('resumes a six-step save, earns a promise, remembers it in another tab and forgets it on request', async () => {
    const key = 'ci.scene.journey.1.kitchen'
    const stored = 'ci.scene.outcomes.1.kitchen'
    company.close()
    sessionStorage.setItem(key, JSON.stringify({ step: 6, choice: 0, plan: 1, away: true }))
    company = open()
    expect(company.story.travel).toBe(true)
    company.travel(false)
    expect(company.storyChoices).toEqual(['Trust the neighbours', 'Start a night shift'])
    expect(company.headset.commands.filter((c) => c.id.startsWith('cast-step-6-'))).toHaveLength(2)
    company.pursue(0)
    expect(company.story.target).toBe('show-herbs')
    expect(company.show.station).toBeTruthy()
    deliver({ type: 'done', action: { do: 'stop' } })
    expect(company.rehearsal().progress.step).toBe(6)
    deliver({ type: 'done', action: { do: 'show', what: 'herbs' } })
    expect(company.rehearsal().progress.step).toBe(7)
    company.close()
    company = open()
    expect(company.story.target).toBe('start-lamp')
    expect(localStorage.getItem(stored)).toBeNull()
    deliver({ type: 'done', action: { do: 'use', what: 'lamp', on: true } })
    const result = company.story.narrative
    expect(company.rehearsal().progress.step).toBe(8)
    expect(JSON.parse(localStorage.getItem(stored)!)).toEqual({ home: 0, latest: 'home' })
    company.pursue()
    expect(company.rehearsal().progress.step).toBe(0)
    company.close()
    company = open()
    await company.act('visitor', 'What did we decide last time?')
    expect(last.lines.at(-2)?.text).toBe(result)
    company.forget()
    expect(company.rememberedDecisions).toEqual({})
    expect(localStorage.getItem(stored)).toBeNull()
  })

  it('keeps the last confirmed route and discovery across trips without saving visitor speech', () => {
    company.close()
    sessionStorage.setItem('ci.scene.journey.1.kitchen', JSON.stringify({ step: 5, choice: 1, plan: 0, away: true }))
    company = open()
    company.discovered('Maya', 'A private note.')
    deliver({ type: 'done', action: { do: 'use', what: 'beacon', on: true } })
    expect(company.rememberedDecisions.route).toBe(company.story.narrative)
    expect(company.rememberedDecisions.plan).toBe(company.story.discovery)
    company.travel(false)
    expect(JSON.parse(localStorage.getItem('ci.scene.outcomes.1.kitchen')!)).toEqual({
      route: 1,
      plan: 0,
      latest: 'route'
    })
  })
  it('carries a completed discovery past the pointing gesture into one improvised turn', async () => {
    company.discovered('Maya', 'The thyme came from next door.', { name: 'Nell', text: 'I remember the pot.' })
    deliver({ type: 'done', action: { do: 'point', at: 'herbs' } })
    expect(
      company
        .rehearsal()
        .events.slice(-2)
        .map((x) => x.actor)
    ).toEqual(['Maya', 'Nell'])
    await company.act('visitor', 'Maya, tell me more.', true)
    expect(last.phase).toBe('Listening')
    expect(JSON.stringify(create.mock.calls.at(-1))).toContain('The thyme came from next door.')
    await company.act('visitor', 'Maya, tell me more.', true)
    expect(last.phase).toBe('Listening')
    expect(JSON.stringify(create.mock.calls.at(-1))).not.toContain('The thyme came from next door.')
  })

  it('does not send dialogue to a public origin even with studio markup', async () => {
    expect(studioHere()).toBe(false)
    expect(source(model)).toBe('WebLLM')
    await company.act('visitor', 'Nell, remember that I collect postcards.')
    expect(fetch).not.toHaveBeenCalled()
    expect(stage.spoken.mock.calls.map((c) => c[0].name)).toEqual(['Nell', 'Maya'])
    expect(recall('kitchen').notes).toEqual(['', 'The guest says they collect postcards'])
    expect(last.notes).toEqual(recall('kitchen').notes)
    expect(recall('workshop').turns).toEqual([])
    company.forget()
    expect(recall('kitchen').turns).toEqual([])
    await vi.advanceTimersByTimeAsync(60000)
    expect(create).toHaveBeenCalledTimes(1)
    vi.stubGlobal('location', { hostname: '127.0.0.1' })
    expect(studioHere()).toBe(true)
  })

  it('aborts an old generation and ignores a late action when a visitor joins', async () => {
    let finish!: (value: ReturnType<typeof response>) => void
    create.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      })
    )
    company.start(true)
    expect(last.watching).toBe(true)
    await company.act('join')
    expect(last.watching).toBe(false)
    expect(interruptGenerate).toHaveBeenCalledOnce()
    finish(response('start-stove'))
    await vi.advanceTimersByTimeAsync(1)
    expect(stage.direct).not.toHaveBeenCalled()
    expect(stage.spoken).toHaveBeenCalledTimes(2)
    expect(recall('kitchen').turns).toHaveLength(1)
  })

  it('never records a half-spoken exchange or queues the second actor after pausing', async () => {
    stage.spoken.mockImplementationOnce(() => company.pause())
    await company.act('visitor', 'Nell, my name is Alex')
    expect(stage.spoken).toHaveBeenCalledTimes(1)
    expect(last.phase).toBe('Paused')
    expect(recall('kitchen')).toEqual({ turns: [], notes: ['', ''] })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('waits for the stage and dispatches only a current, available action', async () => {
    await company.act('join')
    create.mockResolvedValue(response('start-stove'))
    stage.get.mockReturnValue({ ...local, busy: true })
    await vi.advanceTimersByTimeAsync(6000)
    expect(create).toHaveBeenCalledTimes(1)
    stage.get.mockReturnValue(local)
    await vi.advanceTimersByTimeAsync(6000)
    expect(stage.direct).toHaveBeenCalledWith([{ do: 'use', what: 'stove', on: true }])
    stage.get.mockReturnValueOnce(local).mockReturnValue({ ...local, away: true })
    create.mockResolvedValue(response('show-herbs'))
    await company.act('continue')
    expect(stage.direct).toHaveBeenCalledTimes(1)
    company.close()
    await vi.advanceTimersByTimeAsync(20000)
    expect(create).toHaveBeenCalledTimes(3)
    expect(stage.unsubscribe).toHaveBeenCalledOnce()
  })

  it('yields to safety handling and does not perform invented actions or unexpected movement', async () => {
    expect(company.hear('please help', undefined, true)).toBe(false)
    expect(create).not.toHaveBeenCalled()
    for (const action of ['delete', 'start-stove']) {
      create.mockResolvedValue(response(action))
      await company.act('visitor', 'Take a seat', true)
      expect(last.phase).toBe('Retry')
    }
    expect(stage.direct).not.toHaveBeenCalled()
    expect(stage.spoken).not.toHaveBeenCalled()
  })

  it('leaves the rest of “stop everything” to a host on the move, and stops them itself for a plain “be quiet”', () => {
    stage.get.mockReturnValue({ ...local, busy: true })
    const words = (...actions: object[]) => ({ question: false, actions }) as unknown as Parameters<Ensemble['hear']>[1]
    expect(company.hear('Stop everything', words({ do: 'stop' }, { do: 'use', what: 'stove', on: false }), false)).toBe(
      true
    )
    expect(last.phase).toBe('Paused')
    expect(stage.direct).not.toHaveBeenCalled()
    company.hear('Be quiet', words({ do: 'quiet' }), false)
    expect(stage.direct).toHaveBeenCalledWith({ do: 'stop' })
    expect(create).not.toHaveBeenCalled()
  })

  it('bounds each generation and leaves a retry after a timeout', async () => {
    create.mockReturnValueOnce(new Promise(() => {}))
    company.start()
    await vi.advanceTimersByTimeAsync(90001)
    expect(last.phase).toBe('Retry')
    expect(interruptGenerate).toHaveBeenCalledOnce()
    create.mockResolvedValue(response('start-stove'))
    await company.act('continue')
    expect(last.phase).toBe('Listening')
  })

  it('cleans up device sessions, and handles an unavailable browser model without network fallback', async () => {
    company.close()
    const destroy = vi.fn()
    const prompt = vi.fn(async () => response().choices[0].message.content)
    const availability = vi.fn(async () => 'available')
    vi.stubGlobal('LanguageModel', { availability, create: async () => ({ destroy, prompt }) })
    company = open(null)
    expect(await browserReady()).toBe(true)
    await company.act('join')
    expect(destroy).toHaveBeenCalledOnce()
    expect(last.phase).toBe('Listening')
    availability.mockResolvedValue('unavailable')
    expect(await browserReady()).toBe(false)
    await company.act('join')
    expect(last.phase).toBe('Retry')
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('directing an ensemble', () => {
  it('waits for the partner to arrive, records a single observation and clears it on forget', () => {
    company.travel(true)
    const cue = company.directions.inspect.find((item) => item.id === 'inspect-cargo')!
    cue.run()
    const spot = company.show.station!
    expect(spot).toBeDefined()
    company.show.reportPosition?.({ x: spot.x + 3, z: spot.z })
    expect(last.inspection?.text).toBeUndefined()
    company.show.reportPosition?.(spot)
    expect(last.inspection?.text).toMatch(/cold bowl/)
    expect(company.show.reportPosition).toBeUndefined()
    expect(company.rehearsal().events.at(-1)?.actor).toBe(cast.people[1].name)
    company.directions.follow.run()
    expect(company.show.station).toBeUndefined()
    company.forget()
    expect(company.rehearsal().events).toEqual([])
    cue.run()
    expect(company.show.station).toBeUndefined()
  })
  it('revalidates a stage cue, including when called through the headset', () => {
    const cue = company.headset.commands.find((cmd) => cmd.id === 'perform-wave')!
    stage.get.mockReturnValue({ ...local, busy: true })
    cue.run()
    expect(stage.direct).not.toHaveBeenCalled()
    stage.get.mockReturnValue(local)
    cue.run()
    expect(stage.direct).toHaveBeenCalledWith([{ do: 'perform', move: 'wave' }])
    expect(last.automatic).toBe(false)
    company.travel(true)
    cue.run()
    expect(stage.direct).toHaveBeenCalledTimes(1)
  })
  it('offers one independent inspection target per field object with clear names', () => {
    for (const scene of SCENES.filter(hasJourney)) {
      const cast = castFor(scene.id)!
      const group = new Ensemble(scene, cast, {} as AgentService, model, () => {})
      group.travel(true)
      const cues = group.headset.commands
      expect(new Set(cues.map((c) => c.id)).size).toBe(cues.length)
      expect(cues.filter((c) => c.id.startsWith('inspect-'))).toHaveLength(8)
      expect(cues.some((c) => c.id === 'inspect-wildlife')).toBe(true)
      expect(cues.some((c) => c.id === 'inspect-guest')).toBe(true)
      expect(cues.some((c) => c.id === 'inspect-garden')).toBe(true)
      for (const cue of group.directions.inspect) {
        cue.run()
        expect(group.show.station).toBeDefined()
      }
      group.close()
      expect(group.show.station).toBeUndefined()
    }
  })
})

describe('the guest at the workbench', () => {
  it.each([0, 1] as const)('waits for contact before decision %i and keeps it across a return', async (pick) => {
    company.travel(true)
    const meet = company.guestCues[0]
    meet.run()
    expect(stage.direct).toHaveBeenCalledWith([{ do: 'use', what: 'guest', on: true }])
    expect(company.story.outcome).toBe('')
    expect(company.guestCues.map((c) => c.id)).toEqual(['meet-guest'])
    deliver({ type: 'done', action: { do: 'use', what: 'guest', on: true } })
    await vi.advanceTimersByTimeAsync(1)
    expect(last.lines.at(-1)?.name).toBe('Hugo')
    const answers = company.guestCues
    expect(answers).toHaveLength(2)
    expect(company.headset.commands.some((c) => c.id === 'guest-answer-1')).toBe(true)
    answers[pick].run()
    await vi.advanceTimersByTimeAsync(1)
    const result = company.story.encounter.options[pick][3]
    expect(company.story.outcome).toBe(result)
    expect(last.lines.slice(-2).map((l) => l.name)).toEqual(['Hugo', 'Nell'])
    expect(stage.spoken.mock.calls.map((c) => c[1])).toEqual([2, 2, 1])
    expect(company.rehearsal().guestOutcome).toBe(result)
    expect(company.rememberedDecisions.guest).toBe(result)
    expect(company.rehearsal().progress.step).toBe(0)
    answers[1 - pick].run()
    expect(company.story.outcome).toBe(result)
    company.travel(false)
    company.close()
    company = open()
    expect(company.story.outcome).toBe(result)
    company.travel(true)
    expect(company.guestCues).toEqual([])
    company.forget()
    expect(company.story.outcome).toBe('')
    expect(sessionStorage.getItem('ci.scene.journey.1.kitchen')).toBeNull()
  })
  it('routes live dialogue by guest name only at the destination and forgets their separate note', async () => {
    company.travel(true)
    await company.act('visitor', 'Hugo, remember that I collect shells.')
    expect(stage.spoken.mock.calls.map((c) => c[0].name)).toEqual(['Hugo', 'Maya'])
    expect(stage.spoken.mock.calls[0][1]).toBe(2)
    expect(last.notes).toEqual(['', ''])
    expect(last.guestNote).toContain('shells')
    company.close()
    company = open()
    await company.act('visitor', 'Hugo, what do I collect?')
    expect(stage.spoken.mock.calls.at(-2)?.[3]).toBe('You collect shells.')
    company.travel(false)
    await company.act('visitor', 'Is Hugo working?')
    expect(stage.spoken.mock.calls.at(-2)?.[0].name).not.toBe('Hugo')
    expect(stage.spoken.mock.calls.at(-1)?.[0].name).not.toBe('Hugo')
    company.forget()
    expect(recall('kitchen.guest').turns).toEqual([])
    expect(last.guestNote).toBe('')
  })
  it('ignores a stale guest action on another stage', () => {
    company.travel(true)
    const meet = company.guestCues[0]
    company.travel(false)
    stage.direct.mockClear()
    meet.run()
    expect(stage.direct).not.toHaveBeenCalled()
  })
})

describe('daily life on stage', () => {
  const key = 'ci.scene.life.1.kitchen'
  const stove = { type: 'done', action: { do: 'use', what: 'stove', on: true } } as const
  beforeEach(async () => {
    company.close()
    localStorage.removeItem(key)
    vi.setSystemTime(new Date(2026, 7, 12, 13))
    company = open()
    await company.act('join')
  })

  it('credits the physical errand once, speaks in the companion voice and opens the next story next visit', async () => {
    expect(company.show.addressing).toBe(false)
    expect(company.show.routine?.role).toBe(1)
    const project = company.ambitions[0]
    company.daily(true)
    company.help(0, true)
    expect(stage.direct).toHaveBeenCalledWith([stove.action])
    expect(last.life.helped).toBe(0)
    deliver({ type: 'done', action: { do: 'show', what: 'jars' } })
    expect(last.errand?.owner).toBe(0)
    deliver(stove)
    await vi.advanceTimersByTimeAsync(1)
    expect(last.progress.step).toBe(0)
    expect(last.life.trust).toEqual([1, 0, 0])
    expect(last.life.bonds).toEqual([1, 0, 0])
    expect(last.lines.at(-1)).toEqual({ name: cast.people[1].name, text: project.answer })
    company.help(0)
    expect(stage.direct).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(key)).not.toContain(project.answer)
    company.close()
    vi.setSystemTime(new Date(2026, 7, 13, 13))
    company = open()
    await company.act('join')
    expect(last.lines.at(-2)).toEqual({ name: cast.people[0].name, text: project.together })
    expect(company.ambitions[0].goal).not.toBe(project.goal)
    await company.act('visitor', 'What are you working on?')
    expect(last.lines.at(-2)?.text).toBe(company.ambitions[0].request)
    company.forget()
    expect(localStorage.getItem(key)).toBeNull()
    expect(last.life.trust).toEqual([0, 0, 0])
    expect(last.life.news).toEqual([])
    expect(company.ambitions[0].goal).toBe(project.goal)
  })

  it('respects Later in a new tab, answers a named character, and cancels on interruption', async () => {
    company.defer(0)
    company.close()
    company = open()
    await company.act('join')
    expect(last.lines.at(-2)?.text).toBe(company.ambitions[1].request)
    await company.act('visitor', cast.people[1].name + ', can I help?')
    company.hear('Let’s team up', undefined, false)
    expect(last.errand?.owner).toBe(1)
    await company.act('visitor', 'Wait, which jar?')
    expect(stage.direct).toHaveBeenLastCalledWith({ do: 'stop' })
    expect(last.life.helped).toBe(0)
    expect(last.errand).toBeUndefined()
    company.help(1)
    company.pause()
    expect(last.errand).toBeUndefined()
    expect(last.life.trust).toEqual([0, 0, 0])
    company.defer(1)
    expect(company.invitation).toBeUndefined()
    await company.act('join')
    expect(last.lines.at(-2)?.text).toBe('Shall we share these?')
  })

  it('initiates once on a local time boundary, only while available', async () => {
    stage.spoken.mockClear()
    vi.setSystemTime(new Date(2026, 7, 12, 18))
    vi.stubGlobal('document', { hidden: true })
    company.refreshLife()
    expect(stage.spoken).not.toHaveBeenCalled()
    vi.stubGlobal('document', { hidden: false })
    company.refreshLife()
    await vi.advanceTimersByTimeAsync(1)
    company.refreshLife()
    expect(stage.spoken).toHaveBeenCalledOnce()
    expect(last.lines.at(-1)?.text).toBe(company.ambitions[company.invitation!].request)
    company.pause()
    vi.setSystemTime(new Date(2026, 7, 13, 10))
    company.refreshLife()
    expect(stage.spoken).toHaveBeenCalledOnce()
  })

  it('ignores an order refused by the director and a repeat already credited in another tab', async () => {
    company.help(0)
    deliver({ type: 'refused', action: stove.action, trouble: 'unknown' })
    expect(last.errand).toBeUndefined()
    expect(last.life.helped).toBe(0)
    company.help(0)
    const shared = { ...last.life, helped: 1, recent: [{ owner: 0, kind: 'help' }], trust: [1, 0, 0], work: [2, 0, 0] }
    localStorage.setItem(key, JSON.stringify(shared))
    deliver(stove)
    expect(last.life).toEqual(shared)
    expect(last.progress.step).toBe(0)
  })
})

it('keeps a collaborating field host beside the visitor’s instrument instead of sending them to a distant stop', async () => {
  company.close()
  localStorage.removeItem('ci.scene.life.1.kitchen')
  vi.setSystemTime(new Date(2026, 7, 12, 9))
  company = open()
  await company.act('join')
  company.travel(true)
  company.help(2, true)
  const garden = company.location.stage.things.find((t) => t.id === 'garden')!.stand!
  const mark = company.show.routine!
  expect(mark.role).toBe(2)
  const gap = Math.hypot(mark.at.x - garden.x, mark.at.z - garden.z)
  expect(gap).toBeGreaterThan(0.9)
  expect(gap).toBeLessThan(1.66)
  company.daily(true)
  expect(company.show.routine).toBe(mark)
  deliver({ type: 'done', action: { do: 'show', what: 'garden' } })
  await vi.advanceTimersByTimeAsync(1)
  expect(last.life.helped).toBe(4)
  expect(company.show.routine).toBe(mark)
  company.daily(false)
  expect(company.show.routine?.stand).toBeUndefined()
})

describe('companions making plans', () => {
  const key = 'ci.scene.life.1.kitchen'
  const morning = (day: number) => vi.setSystemTime(new Date(2026, 6, day, 9))
  beforeEach(async () => {
    company.close()
    morning(1)
    localStorage.removeItem(key)
    company = open()
    await company.act('join')
    company.daily(true)
  })
  it('listens to both voices, saves a one-time suggestion and hears about the result on return', async () => {
    const first = company.arrangement
    company.hear('Make it a contest', undefined, false)
    await vi.advanceTimersByTimeAsync(10)
    expect(last.life.plans?.suggestion).toBe(2)
    expect(last.lines.slice(-2)).toEqual([
      { name: cast.people[0].name, text: first.story.proposal },
      { name: cast.people[1].name, text: first.story.challenge }
    ])
    expect(localStorage.getItem(key)).not.toContain(first.story.title)
    company.close()
    morning(2)
    company = open()
    await company.act('join')
    expect(last.lines.at(-2)?.text).toBe(first.story.contest)
    expect(last.life.plans?.built).toEqual([2, 0, 0])
    expect(last.life.plans?.suggestion).toBe(0)
    expect(last.life.plans?.ties[0]).toBe(-2)
    company.daily(true)
    company.lookAt(0)
    expect(company.show.exhibit).toBe(0)
    company.lookAt()
    company.reconcile(0)
    company.pause()
    expect(last.life.plans?.ties[0]).toBe(-2)
    company.reconcile(0)
    expect(last.errand?.partner).toBe(1)
    deliver({ type: 'done', action: { do: 'show', what: 'herbs' } })
    expect(last.life.plans?.ties[0]).toBe(0)
    expect(last.life.plans?.built).toEqual([2, 0, 0])
    expect(last.progress.step).toBe(0)
  })
  it('keeps suggestions out of the next pairing and only visits completed work', async () => {
    const old = company.headset.commands.find((c) => c.id === 'cast-plan-2')!
    company.lookAt(2)
    expect(last.exhibit).toBeUndefined()
    morning(4)
    company.refreshLife()
    expect(last.life.plans!.rounds).toBe(3)
    old.run()
    expect(last.life.plans?.suggestion).toBe(0)
    company.lookAt(2)
    expect(last.progress.away).toBe(true)
    expect(last.exhibit).toBe(2)
    company.daily(false)
    expect(company.show.exhibit).toBeUndefined()
    expect(last.exhibit).toBeUndefined()
    company.forget()
    expect(localStorage.getItem(key)).toBeNull()
    expect(last.life.plans!.built).toEqual([0, 0, 0])
    expect(last.life.plans!.ties).toEqual([0, 0, 0])
  })
})

describe('travelling companions', () => {
  const key = 'ci.scene.visits.1.kitchen'
  it('carries a memory and a rivalry to the other host without advancing the main story', async () => {
    await company.act('join')
    const narrative = last.progress
    const invitation = last.visits[0]
    company.joinVisit(invitation)
    await vi.advanceTimersByTimeAsync(20)
    expect(last.lines.slice(-2).map((x) => x.name)).toEqual(['Nell', 'Oren'])
    expect(stage.spoken.mock.calls.slice(-2).map((x) => x[1])).toEqual([1, 3])
    await company.act('visitor', 'Oren, remember that I collect cedar postcards.')
    company.joinActivity(2)
    await vi.advanceTimersByTimeAsync(10)
    company.joinActivity(1)
    expect(last.visits[0].log).toMatchObject({ step: 1, tie: -2, history: [2] })
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(last.visits[0].log)
    expect(localStorage.getItem(key)).not.toContain('postcards')
    company.leaveGathering()
    expect(last.progress).toEqual(narrative)
    expect(recall('kitchen').notes).toEqual(['', ''])
    company.close()
    const away = SCENES.filter(hasJourney).find((s) => s.id === 'storm-orchard')!
    company = new Ensemble(away, castFor(away.id)!, {} as AgentService, model, (s) => {
      last = s
    })
    company.start(false, { source: 'kitchen', step: 1 })
    await vi.advanceTimersByTimeAsync(30)
    expect(company.away).toBe(true)
    expect(last.progress.away).toBe(false)
    expect(last.lines.map((l) => l.name)).toEqual(['Oren', 'Nell'])
    expect(company.show.visitorMood).toBe('contest')
    await company.act('visitor', 'Oren, what do I collect?')
    expect(last.lines.at(-2)).toEqual({ name: 'Oren', text: 'You collect cedar postcards.' })
    company.hear('Work together', undefined, false)
    await vi.advanceTimersByTimeAsync(20)
    expect(last.visits[1].log).toMatchObject({ step: 2, tie: 0, history: [2, 1] })
    company.leaveGathering()
    expect(company.away).toBe(false)
    expect(last.progress.step).toBe(0)
    expect(sessionStorage.getItem('ci.scene.journey.1.storm-orchard')).toBeNull()
    company.forget()
    expect(localStorage.getItem(key)).toBeNull()
    expect(recall('visit.kitchen').notes).toEqual(['', ''])
  })
  it('ignores an old invitation after another tab completes it', async () => {
    await company.act('join')
    const invite = last.visits[0]
    company.joinVisit(invite)
    await vi.advanceTimersByTimeAsync(5)
    const elsewhere = { ...invite.log, step: 1, tie: 2, history: [1] }
    localStorage.setItem(key, JSON.stringify(elsewhere))
    company.joinActivity(2)
    expect(last.meeting).toBeUndefined()
    expect(last.visits[0].log).toEqual(elsewhere)
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(elsewhere)
  })
})

describe('field work with a guest', () => {
  it('waits for each physical cue, credits the right speaker and leaves the plot to the visitor', async () => {
    const start = company.headset.commands.find((c) => c.id === 'cast-work')!
    start.run()
    const run = company.show.exchange!
    expect(last.progress.away).toBe(true)
    expect(stage.spoken).not.toHaveBeenCalled()
    for (const phase of ['walk', 'open', 'lift', 'pass', 'pair', 'place', 'close', 'return'] as const) {
      run.move(phase)
      await vi.advanceTimersByTimeAsync(1)
      expect(last.work).toBe(phase)
    }
    expect(stage.spoken.mock.calls.map((c) => c[1])).toEqual([1, 2, 1, 2])
    expect(last.lines.map((l) => l.text)).toEqual([run.story.lead, run.story.reply, run.story.paired, run.story.finish])
    run.finish(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(last.work).toBeUndefined()
    expect(last.progress.step).toBe(0)
    expect(last.progress.guest).toBeUndefined()
    expect(last.action).toContain('Complete')
    expect(company.show.exchange).toBeUndefined()
  })
  it('follows the guest decision with teamwork and cancels the scene on travel', async () => {
    company.travel(true)
    company.show.workReady = true
    deliver({ type: 'done', action: { do: 'use', what: 'guest', on: true } })
    await vi.advanceTimersByTimeAsync(1)
    company.guestCues[1].run()
    await vi.advanceTimersByTimeAsync(1)
    const run = company.show.exchange!
    expect(run).toBeDefined()
    expect(last.progress.guest).toBe(1)
    company.travel(false)
    run.move('open')
    run.finish(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(last.progress.away).toBe(false)
    expect(last.work).toBeUndefined()
    expect(stage.spoken).toHaveBeenCalledTimes(3)
    expect(last.action).not.toContain('Complete')
  })
  it('takes an explicit prop direction and respects a stop before a late render', async () => {
    expect(company.hear('Could you pass the bean tin?', undefined, false)).toBe(true)
    const run = company.show.exchange!
    expect(run.story.object).toBe('bean tin')
    company.pause()
    run.move('open')
    run.finish(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(last.phase).toBe('Paused')
    expect(last.work).toBeUndefined()
    expect(stage.spoken).not.toHaveBeenCalled()
    expect(company.hear('Show me the handoff', undefined, true)).toBe(false)
    expect(company.show.exchange).toBeUndefined()
  })
  it('returns control if a mesh never becomes ready', async () => {
    const play = company.workTogether()
    await vi.advanceTimersByTimeAsync(45050)
    await play
    expect(last.work).toBeUndefined()
    expect(company.show.exchange).toBeUndefined()
    expect(stage.spoken).not.toHaveBeenCalled()
    expect(last.action).toContain('stopped')
  })
})

it('plays the standalone handoff without inference or a change to the saved journey', async () => {
  company.close()
  const key = 'ci.scene.journey.1.kitchen'
  const save = JSON.stringify({ step: 1, away: false })
  sessionStorage.setItem(key, save)
  company = new Ensemble(
    kitchen,
    cast,
    {} as AgentService,
    null,
    (s) => {
      last = s
    },
    true
  )
  company.start()
  expect(last.progress.away).toBe(true)
  expect(last.automatic).toBe(false)
  expect(company.headset.commands.map((c) => c.id)).toEqual(['cast-work'])
  const run = company.show.exchange!
  for (const phase of ['open', 'lift', 'pair', 'place'] as const) {
    run.move(phase)
    await vi.advanceTimersByTimeAsync(1)
  }
  run.finish(true)
  await vi.advanceTimersByTimeAsync(12000)
  expect(stage.spoken).toHaveBeenCalledTimes(4)
  expect(last.action).toContain('Complete')
  expect(sessionStorage.getItem(key)).toBe(save)
  expect(create).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

describe('returning to a cast on this browser', () => {
  const key = 'ci.scene.continuity.1.kitchen'
  const travel = () => {
    company.close()
    for (const prefix of [
      'ci.scene.ensemble.1.kitchen',
      'ci.scene.ensemble.1.kitchen.guest',
      'ci.scene.journey.1.kitchen'
    ])
      sessionStorage.removeItem(prefix)
    company = open(model, !!readContinuity('kitchen'))
  }

  it('keeps notes and chapter tab-only until enabled, then restores them without a transcript', async () => {
    await company.act('visitor', 'Nell, remember that I collect postcards.')
    expect(localStorage.getItem(key)).toBeNull()
    company.rememberAcrossVisits(true)
    await company.act('visitor', 'A detail meant only for this tab.')
    deliver({ type: 'done', action: { do: 'use', what: 'stove', on: true } })
    const saved = localStorage.getItem(key)!
    expect(saved).toContain('postcards')
    expect(saved).not.toMatch(/A detail|Shall we share|I can split|visitor|turns/)
    travel()
    expect(company.storyChoices).toEqual(['Stretch the broth', 'Call the market'])
    await company.act('visitor', 'Nell, what do I collect?')
    expect(last.lines.at(-2)).toEqual({ name: 'Nell', text: 'You collect postcards.' })
    expect(last.rememberAcrossVisits).toBe(true)
    expect(recall('kitchen').turns).toHaveLength(1)
    company.forget()
    expect(localStorage.getItem(key)).toBeNull()
    expect(last.rememberAcrossVisits).toBe(false)
    travel()
    expect(company.storyChoices).toBeUndefined()
    expect(company.story.target).toBe('start-stove')
  })

  it('restores an outing separately and never imports the guest’s note into the home pair', async () => {
    company.rememberAcrossVisits(true)
    company.travel(true)
    await company.act('visitor', 'Hugo, remember that I collect pendants.')
    travel()
    expect(company.away).toBe(true)
    await company.act('visitor', 'Hugo, what do I collect?')
    expect(last.lines.at(-2)).toEqual({ name: 'Hugo', text: 'You collect pendants.' })
    company.travel(false)
    await company.act('visitor', 'Maya, what do I collect?')
    expect(JSON.stringify(create.mock.calls.at(-1))).not.toContain('pendants')
    company.rememberAcrossVisits(false)
    expect(localStorage.getItem(key)).toBeNull()
    travel()
    await company.act('join')
    expect(last.guestNote).toBe('')
  })

  it('does not save a partial exchange or recreate a story forgotten by another tab', async () => {
    company.rememberAcrossVisits(true)
    stage.spoken.mockImplementationOnce(() => company.pause())
    await company.act('visitor', 'My name is Atlas')
    expect(localStorage.getItem(key)).not.toContain('Atlas')
    await company.act('visitor', 'Nell, remember that I collect buttons.')
    localStorage.removeItem(key)
    await company.act('visitor', 'Nell, what do I collect?')
    expect(JSON.stringify(create.mock.calls.at(-1))).not.toContain('buttons')
    expect(localStorage.getItem(key)).toBeNull()
    expect(last.rememberAcrossVisits).toBe(false)
  })

  it('respects a negative answer and resolves a spoken choice only at the pending fork', async () => {
    deliver({ type: 'done', action: { do: 'use', what: 'stove', on: true } })
    expect(company.hear('Don’t call the market.', undefined, false)).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(last.progress.choice).toBeUndefined()
    create.mockResolvedValue(response('show-herbs'))
    expect(company.hear('Let’s try the first option, please.', undefined, false)).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(last.progress.choice).toBe(0)
    expect(stage.direct).toHaveBeenCalledWith([{ do: 'show', what: 'herbs' }])
    expect(last.progress.step).toBe(1)
    deliver({ type: 'done', action: { do: 'show', what: 'herbs' } })
    expect(last.progress.step).toBe(2)
  })
})

describe('a saved cast chapter', () => {
  const key = 'ci.scene.continuity.1.kitchen'
  const day = 86400000
  it('never opts in by observation and expires after 30 days without a chapter or note change', async () => {
    expect(setContinuity('kitchen', false)).toBe(true)
    expect(readContinuity('kitchen')).toBeUndefined()
    expect(setContinuity('kitchen', true)).toBe(true)
    company.close()
    company = open(model, true)
    await company.act('visitor', 'Nell, remember that I collect indigo postcards.')
    const saved = readContinuity('kitchen')!
    expect(saved.notes).toEqual(['', 'The guest says they collect indigo postcards'])
    vi.setSystemTime(Date.now() + 20 * day)
    await company.act('join')
    expect(readContinuity('kitchen')!.expires).toBe(saved.expires)
    expect(readContinuity('workshop')).toBeUndefined()
    vi.setSystemTime(saved.expires)
    expect(readContinuity('kitchen')).toBeUndefined()
    expect(localStorage.getItem(key)).toBeNull()
    expect(recall('kitchen')).toEqual({ notes: ['', ''], turns: [] })
    await company.act('visitor', 'Nell, what do I collect?')
    expect(JSON.stringify(create.mock.calls.at(-1))).not.toContain('indigo')
  })

  it('excludes cross-world meetings and discards corrupt or expired records before consent', () => {
    expect(setContinuity('kitchen', true)).toBe(true)
    const saved = readContinuity('kitchen')!
    for (const malformed of [
      { ...saved, expires: 0 },
      { ...saved, progress: { step: 9, away: true } },
      { ...saved, notes: ['bad', 'x'.repeat(241)] },
      { ...saved, guestNotes: ['bad'] }
    ]) {
      localStorage.setItem(key, JSON.stringify(malformed))
      expect(readContinuity('kitchen')).toBeUndefined()
      expect(localStorage.getItem(key)).toBeNull()
    }
    expect(clearContinuity('kitchen')).toBe(true)
    expect(setContinuity('kitchen', true)).toBe(true)
    expect(Object.keys(readContinuity('kitchen')!).sort()).toEqual([
      'expires',
      'guestNotes',
      'notes',
      'progress',
      'revision'
    ])
  })

  it('leaves a working, visibly unsaved tab if device storage is blocked', async () => {
    const blocked = () => {
      throw Error('denied')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
    expect(setContinuity('kitchen', false)).toBe(true)
    expect(setContinuity('kitchen', true)).toBe(false)
    company.rememberAcrossVisits(true)
    await company.act('visitor', 'Nell, remember that I collect coins.')
    expect(last.memoryError).toBe(true)
    expect(last.rememberAcrossVisits).toBe(false)
    expect(last.notes[1]).toContain('coins')
  })

  it('leaves a durable chapter intact and out of the prompt when joining unchecked', async () => {
    company.rememberAcrossVisits(true)
    await company.act('visitor', 'Nell, remember that I collect postcards.')
    deliver({ type: 'done', action: { do: 'use', what: 'stove', on: true } })
    const prior = localStorage.getItem(key)
    company.close()
    expect(setContinuity('kitchen', false)).toBe(true)
    company = open()
    await company.act('join')
    expect(last.notes).toEqual(['', ''])
    expect(last.otherSave).toBe(true)
    expect(last.progress.step).toBe(0)
    expect(JSON.stringify(create.mock.calls.at(-1))).not.toContain('postcards')
    company.forget()
    expect(localStorage.getItem(key)).toBe(prior)
    company.close()
    company = open(model, true)
    await company.act('visitor', 'Nell, what do I collect?')
    expect(last.notes[1]).toContain('postcards')
    expect(last.progress.step).toBe(1)
  })

  it('partitions tab history and enduring notes by account and scene', async () => {
    company.close()
    owner = 'first-account'
    expect(setContinuity('kitchen', true)).toBe(true)
    company = open(model, true)
    await company.act('visitor', 'Nell, remember that I collect postcards.')
    expect(readContinuity('kitchen')?.notes[1]).toContain('postcards')
    expect(JSON.stringify(create.mock.calls.at(-1))).not.toContain(owner)
    expect(localStorage.getItem(key)).toBeNull()
    company.close()
    owner = 'second-account'
    expect(readContinuity('kitchen')).toBeUndefined()
    company = open()
    await company.act('join')
    expect(JSON.stringify(create.mock.calls.at(-1))).not.toContain('postcards')
    company.forget()
    owner = 'first-account'
    expect(readContinuity('kitchen')?.notes[1]).toContain('postcards')
    owner = null
    expect(readContinuity('kitchen')).toBeUndefined()
  })

  it('never overwrites the current save with a stale chapter', () => {
    company.rememberAcrossVisits(true)
    const newer = { ...readContinuity('kitchen'), revision: 'a-new-chapter', progress: { step: 1, away: false } }
    localStorage.setItem(key, JSON.stringify(newer))
    company.travel(true)
    expect(readContinuity('kitchen')).toEqual(newer)
    expect(last.rememberAcrossVisits).toBe(false)
  })
})
