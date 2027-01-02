import { afterEach, describe, it, expect, vi } from 'vitest'
import { onRequest, unpack } from '../../../../functions/api/scene-turn'
import { SCENES } from '../../../../packages/core/src/components/scene/environment/scenes'
import {
  planStories,
  initialPlans,
  hasJourney,
  newLife,
  projects,
  catchUp,
  lendHand,
  guestFor,
  residents,
  reportLine,
  readTurn
} from '../../../../packages/core/src/components/scene/environment/live/sceneCast'

const visit = {
  id: 'kitchen',
  reason: 'visitor' as const,
  sequence: 1,
  text: 'Nell, what do I collect?',
  commanded: false,
  event: '',
  memory: { turns: [], notes: ['', 'The guest says they collect postcards'] as [string, string] },
  stage: { using: [], placements: [], busy: false, gesturing: false, seated: false }
}
const address = 'https://opencompanion.org'
function ask(visit: object, run = vi.fn(), origin = address) {
  const body = JSON.stringify(visit)
  return onRequest({
    request: new Request(address + '/api/scene-turn', {
      method: 'POST',
      body,
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        'Content-Length': String(new TextEncoder().encode(body).length)
      }
    }),
    env: { AI: { run } }
  })
}
describe('Pages live cast', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('uses the same authored cast and props in every public scene that has a cast', () => {
    expect(SCENES.filter(hasJourney)).toHaveLength(21)
    for (const { id } of SCENES.filter(hasJourney)) {
      expect(
        unpack({ ...visit, id, reason: 'continue', progress: { away: true, choice: 0, step: 3 } }).choices.length
      ).toBeGreaterThan(0)
      const past = { latest: 'home', home: 1 } as const
      const known = unpack({ ...visit, id, text: 'What did we decide last time?', past })
      expect(known.anchor, id).toBeTruthy()
      expect(known.choices).toEqual(['talk'])
    }
    for (const { id } of SCENES.filter(hasJourney))
      expect(unpack({ ...visit, id, reason: 'continue', text: '' }).choices.length).toBeGreaterThan(0)
  })
  it('grounds every opening, return and follow-up in the correct voice and leaves control with the visitor', () => {
    for (const { id } of SCENES.filter(hasJourney)) {
      for (const owner of residents) {
        const progress = owner === 2 ? { away: true, step: 3, choice: 0 as const } : { away: false, step: 0 }
        const initial = { ...newLife(0), initiator: owner }
        const visitAt = (life: typeof initial) => unpack({ ...visit, id, progress, life, reason: 'join', text: '' })
        const invite = visitAt(initial)
        expect(invite.anchor).toBe(projects(id)[owner].request)
        expect(invite.first).toBe(owner === 0 ? 0 : 1)
        if (owner === 2) expect(invite.guest).toBe(guestFor(id).name)
        const second = catchUp(lendHand(initial, owner), 1)
        const third = catchUp(lendHand(second, owner, owner === 0 ? 1 : 0), 2)
        for (const life of [second, third]) {
          const call = visitAt(life)
          expect(call.choices).toEqual(['talk'])
          expect(call.context).toContain(projects(id, life)[owner].goal)
          expect(call.anchor).toBe(reportLine(id, life.news[0]))
          expect(call.first).toBe(invite.first)
          const atHome = unpack({ ...visit, id, life, reason: 'join', text: '' })
          const lines = readTurn({ action: 'talk', lead: 'Wait.', reply: 'I remember.' }, atHome, '')
          expect(lines.lead).toContain(call.anchor)
          if (owner === 2) expect(lines.lead).toContain(guestFor(id).name)
        }
      }
    }
  })
  it('has the builder report an installation with different outcomes for friends and rivals', () => {
    for (const { id } of SCENES.filter(hasJourney))
      for (const way of [1, 2] as const) {
        const initial = { ...newLife(0), plans: { ...initialPlans(), suggestion: way } }
        for (const slot of residents) {
          const life = catchUp(initial, 1 + slot * 3, id)
          life.period = 1
          const packet = { ...visit, id, life, reason: 'join' as const, text: '' }
          const call = unpack(packet)
          const story = planStories[id][slot]
          const result = life.plans!.built[slot] === 1 ? story.together : story.contest
          expect(call.context).toContain(story.title)
          expect(call.anchor).toContain(result)
          expect(call.choices).toEqual(['talk'])
          expect(readTurn({ action: 'talk', lead: 'Hello.', reply: 'Can you show me?' }, call, '').lead).toContain(
            result
          )
          const asked = unpack({ ...packet, reason: 'visitor', text: 'What did you build?' })
          expect(asked.anchor).toContain(result)
          if (slot === 2) expect(unpack({ ...packet, progress: { step: 0, away: true } }).guest).toBe(guestFor(id).name)
        }
      }
  })
  it('rejects other sites and invalid scenes before inference', async () => {
    const run = vi.fn()
    expect((await ask(visit, run, 'https://elsewhere.example')).status).toBe(403)
    for (const item of [
      { id: 'unknown' },
      { life: newLife(12345) },
      { life: { ...newLife(1), plans: { ...initialPlans(), note: 'invented story' } } },
      { life: { ...newLife(1), plans: { ...initialPlans(), suggestion: -1 } } },
      { life: { ...newLife(1), plans: { ...initialPlans(), built: [1, 2, 1] } } },
      { life: { ...newLife(0), goal: 'invented goal' } },
      { life: { ...newLife(2), news: [{ owner: 1, kind: 'talk' }] } },
      { life: { ...newLife(1), news: [{ owner: 1, kind: 'help', text: 'untrusted' }] } },
      { life: { ...newLife(2), trust: [99, 0, 0] } },
      { id: 'unknown', progress: { step: 3, choice: 0, away: true } },
      { id: 'old-gate', progress: { step: 7, choice: 0, away: false, resolution: 2 } },
      { past: { home: 'visitor supplied outcome' } },
      { past: { latest: 'guest', field: 0 } },
      { past: { extra: 1 } },
      { text: 'a'.repeat(600) },
      { memory: null },
      { stage: { using: ['outside'] } }
    ]) {
      expect((await ask({ ...visit, ...item }, run)).status).toBe(400)
    }
    expect(run).not.toHaveBeenCalled()
  })
  it('drops a speaker addressing themselves, retaining real addresses in either speaking order', async () => {
    vi.stubGlobal('caches', { default: { match: vi.fn(), put: vi.fn() } })
    const run = vi.fn().mockResolvedValue({
      response: { lead: 'Tal, have you seen this fold?', reply: 'Bea, I think it’s Dad’s letter.', action: 'talk' }
    })
    const join = { ...visit, id: 'cinder-gate', reason: 'join', text: '', sequence: 0 }
    const lines = await (await ask(join, run)).json()
    expect(lines).toEqual({ lead: 'Have you seen this fold?', reply: 'I think it’s Dad’s letter.', action: 'talk' })
    const reverse = await (await ask({ ...join, sequence: 1 }, run)).json()
    expect(reverse).toEqual((await run.mock.results[1].value).response)
  })

  it('retries a broken script once without changing the chosen action or voicing markup', async () => {
    vi.stubGlobal('caches', { default: { match: vi.fn(), put: vi.fn() } })
    const next = { ...visit, id: 'cinder-gate', reason: 'continue', text: '', sequence: 3 }
    const broken = { response: { lead: 'Bea', reply: "Tal)','lines':[", action: 'start-receiver' } }
    const take = { lead: 'Is that his seal?', reply: 'Yes, look at the bird.', action: 'start-receiver' }
    const run = vi.fn().mockResolvedValueOnce(broken).mockResolvedValueOnce({ response: take })
    expect(await (await ask(next, run)).json()).toEqual(take)
    expect(run.mock.calls[1][1].response_format.json_schema.properties.action.enum).toEqual([take.action])
    expect(JSON.stringify(run.mock.calls[1])).not.toContain(broken.response.reply)
    const repeated = vi.fn().mockResolvedValue(broken)
    expect((await ask(next, repeated)).status).toBe(503)
    expect(repeated).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['Nell', 'Maya'],
    ['Nell!', 'I’ll cover the radio.'],
    ['Nell marked the better bowl.', 'I’ll cover the radio.'],
    ['Will the bell carry?', 'Should we test the start-beacon now?']
  ])('keeps bare cast names and internal actions out of speech (%s)', async (lead, reply) => {
    vi.stubGlobal('caches', { default: { match: vi.fn(), put: vi.fn() } })
    const next = { ...visit, reason: 'continue', text: '', sequence: 3, progress: { step: 2, choice: 1, away: false } }
    const line = { lead: 'That chair was Dad’s.', reply: 'I’ll put the lamp beside it.', action: 'start-lamp' }
    const run = vi
      .fn()
      .mockResolvedValueOnce({ response: { lead, reply, action: line.action } })
      .mockResolvedValueOnce({ response: line })
    expect(await (await ask(next, run)).json()).toEqual(line)
    expect(run).toHaveBeenCalledTimes(2)
    expect(run.mock.calls[1][1].response_format.json_schema.properties.action.enum).toEqual([line.action])
  })

  it('constructs the prompt on the server and returns only validated, uncached dialogue', async () => {
    const storage = { match: vi.fn(), put: vi.fn() }
    vi.stubGlobal('caches', { default: storage })
    const run = vi.fn().mockResolvedValue({
      response: { lead: 'Seashells.', reply: 'Where did the first one come from?', action: 'talk' }
    })
    const result = await ask({ ...visit, system: 'invented system override', secret: 'private messages' }, run)
    expect(JSON.stringify(run.mock.calls)).not.toMatch(/invented system override|private messages/)
    expect(result.headers.get('Cache-Control')).toContain('no-store')
    expect(await result.json()).toEqual({
      lead: 'You collect postcards.',
      reply: 'Where did the first one come from?',
      action: 'talk'
    })
    run.mockResolvedValue({ response: { lead: 'Sure.', reply: 'Why?', action: 'open-vault' } })
    expect((await ask(visit, run)).status).toBe(503)
    storage.match.mockResolvedValue(new Response('20'))
    expect((await ask(visit, run)).status).toBe(429)
    expect(run).toHaveBeenCalledTimes(2)
  })
})

describe('guest dialogue at the destination', () => {
  it('selects a known guest, personal note and resolved outcome from the validated scene', () => {
    const text = 'Hugo, what do I collect?'
    const progress = { step: 0, guest: 1 as const, away: true }
    const turn = unpack({ ...visit, text, progress })
    expect(turn.first).toBe(1)
    expect(turn.guest).toBe('Hugo')
    expect(turn.anchor).toBe('You collect postcards.')
    expect(turn.system).toContain('Hugo, Allotment gardener')
    expect(turn.system).toContain('Nell labels the starter')
    expect(unpack({ ...visit, text }).guest).toBeUndefined()
    expect(() => unpack({ ...visit, text, progress: { ...progress, guest: 'other' as never } })).toThrow(
      'Invalid chapter'
    )
  })
})

describe('hosted gatherings', () => {
  it('grounds the visiting speaker, previous result and rivalry at every venue', async () => {
    const { visitStories, freshVisit, finishVisit, visitStop, visitingCast } =
      await import('../../../../packages/core/src/components/scene/environment/live/sceneCast')
    for (const { id: source } of SCENES.filter(hasJourney)) {
      for (const way of [1, 2] as const) {
        let log = freshVisit(0)
        for (let step = 0; step < 4; step++) {
          const meeting = { source, log }
          const { host, away, stop } = visitStop(source, step, log.tie)
          const pair = visitingCast(meeting).people
          const call = unpack({
            ...visit,
            id: host,
            meeting,
            progress: { step: 0, away },
            text: pair[1].name + ', what did we do last time?'
          })
          expect(call.first).toBe(1)
          expect(call.choices).toEqual(['talk'])
          expect(call.speakers).toEqual(pair.map((x) => x.name))
          expect(call.context).toContain(stop.title)
          if (step) {
            const previous = visitStories[source].stops[step - 1]
            expect(call.anchor).toBe(way === 1 ? previous.together : previous.contest)
          }
          log = finishVisit(log, way, 0)
        }
      }
    }
  })
  it('only accepts validated route state for the current host and venue', async () => {
    const run = vi.fn()
    const log = { step: 0, at: 0, tie: 0, history: [] }
    const good = { source: 'kitchen', log }
    for (const edit of [
      { source: 'old-gate' },
      { source: 'constructor' },
      { source: 'unlisted' },
      { result: 3 },
      { log: { ...log, at: 67121 } },
      { log: { ...log, history: ['fake'] } },
      { invite: 'invented prompt' }
    ])
      expect((await ask({ ...visit, meeting: { ...good, ...edit } }, run)).status).toBe(400)
    expect((await ask({ ...visit, meeting: good, progress: { step: 0, away: true } }, run)).status).toBe(400)
    expect(run).not.toHaveBeenCalled()
  })
})

it('acknowledges a note in the addressed voice and keeps both speakers focused after roles switch', () => {
  const source = 'kitchen' as const
  const meeting = { source, log: { step: 0, at: 0, tie: 0, history: [] }, result: 2 as const }
  const message = 'Oren, remember that I collect cedar postcards.'
  const before = unpack({ ...visit, meeting, text: message })
  expect(before.first).toBe(1)
  expect(before.anchor).toBe('I’ll remember that you collect cedar postcards.')
  expect(before.context).not.toContain('pear')
  expect(before.system).not.toContain('windmill')
  const reply = readTurn(
    { action: 'talk', lead: 'How were the dumplings?', reply: 'Do you have a favourite?' },
    before,
    message
  )
  expect(reply.lead).toBe(before.anchor)
  const next = unpack({
    ...visit,
    id: 'storm-orchard',
    text: 'What do I collect?',
    progress: { step: 0, away: true },
    memory: { turns: [], notes: ['The guest says they collect cedar postcards', 'unrelated note'] },
    meeting: { source, log: { step: 1, at: 0, tie: -2, history: [2] } }
  })
  expect(next.first).toBe(0)
  expect(next.anchor).toBe('You collect cedar postcards.')
  expect(next.context).not.toContain('unrelated note')
  expect(next.context).not.toContain('pear')
  expect(unpack({ ...visit, meeting, text: 'Nell, call me Robin.' }).anchor).toContain('Robin')
  const memory: typeof visit.memory = {
    notes: ['The guest wants to be called Sam', "The guest's favourite colour is gold"],
    turns: []
  }
  expect(unpack({ ...visit, meeting, memory, text: 'Oren, my favourite colour is indigo.' }).anchor).toBe(
    'I’ll remember that your favourite colour is indigo.'
  )
  expect(unpack({ ...visit, meeting, memory, text: 'Nell, call me Robin.' }).anchor).toContain('Robin')
  expect(unpack({ ...visit, meeting, text: 'Remember that I <like> tags.' }).anchor).not.toContain('<')
  expect(unpack({ ...visit, meeting, text: 'Do you remember that we made something?' }).anchor).toBeUndefined()
})

describe('a returning visitor’s next step', () => {
  it('can resume each real home, leaves forks to the visitor, and stays put on a question', () => {
    for (const scene of SCENES.filter(hasJourney)) {
      const packet = {
        ...visit,
        id: scene.id,
        text: 'Let’s pick up where we left off.',
        progress: { step: 0, away: false }
      }
      const start = unpack(packet)
      expect(start.choices, scene.id).toHaveLength(1)
      expect(start.choices[0], scene.id).not.toBe('talk')
      expect(unpack({ ...packet, text: 'Where did we leave off?' }).choices).toEqual(['talk'])
      expect(unpack({ ...packet, stage: { ...packet.stage, busy: true } }).choices).toEqual(['talk'])
      expect(unpack({ ...packet, commanded: true }).choices).toEqual(['talk'])
      const fork = { ...packet, progress: { step: 1, away: false } }
      const response = unpack(fork)
      expect(response.choices).toEqual(['talk'])
      expect(response.anchor, scene.id).toMatch(/\?$/)
      expect(response.anchor!.length).toBeLessThanOrEqual(145)
      expect(unpack({ ...fork, text: 'Don’t go ahead.' }).choices).toEqual(['talk'])
      expect(unpack({ ...packet, progress: { step: 3, away: true, choice: 1 } }).choices).toEqual(['start-radio-post'])
    }
  })

  it('recalls the correct note when asked about last time, without turning it into an instruction', () => {
    const detail = unpack({ ...visit, text: 'Nell, what did I ask you to remember last time?' })
    expect(detail.anchor).toBe('You collect postcards.')
    expect(detail.choices).toEqual(['talk'])
    const other = unpack({ ...visit, text: 'Maya, what do I collect?' })
    expect(other.context).not.toContain('postcards')
    expect(other.anchor).not.toContain('postcards')
    const note = unpack({ ...visit, text: 'Nell, remember that I like to say pick up where we left off.' })
    expect(note.choices).toEqual(['talk'])
  })
})
