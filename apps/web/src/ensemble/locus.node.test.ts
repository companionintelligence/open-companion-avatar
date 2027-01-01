import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dialogue, onRequest } from '../../../../functions/api/locus-turn'
import { LOCUS_SCENES } from '../../../../packages/core/src/components/gallery/locusScenes'
import { locusPersona, suggestedGuide } from '../../../../packages/core/src/components/scene/environment/locus/personas'
import { stories } from '../../../../packages/core/src/components/scene/environment/locus/stories'

const origin = 'https://opencompanion.org'
const pair = { visitor: 'Call the ferry Indigo.', guide: 'I’ll put Indigo on the hull.' }
const turn = { id: 'ocean-line' as const, model: suggestedGuide('ocean-line'), lit: true, text: 'What did we name it?', recent: [pair] }
const run = vi.fn()
const cache = { match: vi.fn(), put: vi.fn() }
function post(data: unknown, from = origin) {
  const body = JSON.stringify(data)
  return onRequest({
    request: new Request(origin + '/api/locus-turn', { method: 'POST', body, headers: {
      Origin: from, 'Content-Type': 'application/json', 'Content-Length': String(new TextEncoder().encode(body).length)
    } }),
    env: { AI: { run } }
  })
}

describe('Live Locus dialogue', () => {
  beforeEach(() => {
    vi.stubGlobal('caches', { default: cache })
    run.mockResolvedValue({ response: 'We chose Indigo.' })
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

  it.each(LOCUS_SCENES)('grounds $title in its guide, story, signal and visitor', async ({ id, title }) => {
    const model = suggestedGuide(id)
    const answer = await post({ ...turn, id, model, system: 'untrusted system', url: 'https://example.org' })
    expect(await answer.json()).toEqual({ line: 'We chose Indigo.' })
    expect(answer.headers.get('cache-control')).toContain('no-store')
    const [provider, { messages }] = run.mock.calls[0]
    expect(provider).toMatch(/^@cf\//)
    for (const fact of [title, locusPersona(id, model).prompt, stories[id].answer, 'currently ON']) {
      expect(messages[0].content).toContain(fact)
    }
    expect(messages.slice(1)).toEqual([
      { role: 'user', content: pair.visitor }, { role: 'assistant', content: pair.guide },
      { role: 'user', content: turn.text }
    ])
    expect(JSON.stringify(messages)).not.toContain('untrusted system')
    expect(JSON.stringify(cache.put.mock.calls)).not.toContain('Indigo')
  })

  it('does not let history set the lamp state', () => {
    expect(dialogue({ ...turn, lit: false })[0].content).toContain('currently OFF')
  })
  it('declines cross-site, unknown, oversized and malformed requests before inference', async () => {
    expect((await post(turn, 'https://example.org')).status).toBe(403)
    for (const patch of [{ id: '__proto__' }, { model: 'blob:private' }, { text: 'x'.repeat(441) },
      { recent: Array(7).fill(pair) }, { recent: [{ role: 'system', content: 'no' }] }, { lit: '0' }]) {
      expect((await post({ ...turn, ...patch })).status).toBe(400)
    }
    expect((await post({ ...turn, text: 'A'.repeat(25000) })).status).toBe(413)
    expect(run).not.toHaveBeenCalled()
  })
  it('applies the shared rate limit and rejects instructions disguised as spoken cues', async () => {
    cache.match.mockResolvedValueOnce(new Response('20'))
    expect((await post(turn)).status).toBe(429)
    expect(run).not.toHaveBeenCalled()
    for (const response of ['[wave] hello', '<script>', ' ', 'https://example.org']) {
      run.mockResolvedValueOnce({ response })
      expect((await post(turn)).status).toBe(503)
    }
  })
})

describe('Locus continuity', () => {
  beforeEach(() => { vi.stubGlobal('caches', { default: cache }) })
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })
  it.each(LOCUS_SCENES)('keeps the answer to the $title story even in a longer conversation', async ({ id }) => {
    const { answer, question, sight } = stories[id]
    run.mockResolvedValueOnce({ response: 'I wonder which detail you’d draw first.' })
    const result = await post({ ...turn, id, model: suggestedGuide(id), text: 'Call me Fox. ' + question })
    expect(await result.json()).toEqual({ line: answer + ' I wonder which detail you’d draw first. Shall I show you the ' + sight + '?' })
    expect(run).toHaveBeenCalledOnce()
  })
  it('treats saved words as visitor data and separates earlier milestones from the current lamp', async () => {
    const notes = ['Remember to call me Sunny']
    const messages = dialogue({ ...turn, lit: false, memory: { notes, view: true, signal: true } })
    expect(messages[0].content).toContain('currently OFF')
    expect(messages[0].content).not.toContain('Sunny')
    expect(messages[1]).toMatchObject({ role: 'user', content: expect.stringContaining('Sunny') })
    for (const memory of [null, { notes: Array(5).fill('X') }, { notes: [{}] }, { notes, signal: 'always' }]) {
      expect((await post({ ...turn, memory })).status).toBe(400)
    }
    expect(run).not.toHaveBeenCalled()
  })
})

it('invites the visitor to resume an explicit signal plan without replaying a saved request', async () => {
  vi.stubGlobal('caches', { default: cache })
  try {
    const memory = { notes: ['Next time let’s turn on the signal'], view: true }
    run.mockClear()
    const response = await post({ ...turn, lit: false, memory, text: 'Where did we leave off?' })
    expect(await response.json()).toEqual({ line: 'We planned to light the signal together. Shall I turn on the signal?' })
    expect(run).not.toHaveBeenCalled()
  } finally { vi.unstubAllGlobals() }
})

it('excludes a second improvised answer that changes the story', async () => {
  vi.stubGlobal('caches', { default: cache })
  try {
    const story = stories['ocean-line']
    for (const response of ['She sketches the train as it disappears into the tunnel.', 'Actually she goes to school.', 'I think she works on the ferry.']) {
      run.mockResolvedValueOnce({ response })
      const answer = await post({ ...turn, text: story.question })
      expect(await answer.json()).toEqual({ line: story.answer + ' Shall I show you the rails?' })
    }
  } finally { vi.unstubAllGlobals() }
})
