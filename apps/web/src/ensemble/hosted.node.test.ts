import { afterEach, describe, it, expect, vi } from 'vitest'
import { onRequest, unpack } from '../../../../functions/api/scene-turn'
import { SCENES } from '../../../../packages/core/src/components/scene/environment/scenes'
import { hasJourney } from '../../../../packages/core/src/components/scene/environment/live/sceneCast'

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
  it('rejects other sites and invalid scenes before inference', async () => {
    const run = vi.fn()
    expect((await ask(visit, run, 'https://elsewhere.example')).status).toBe(403)
    for (const item of [
      { id: 'unknown' },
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
