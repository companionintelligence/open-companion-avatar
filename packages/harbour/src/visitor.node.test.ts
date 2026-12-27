import { afterEach, expect, it, vi } from 'vitest'
import { onRequest } from '../../../functions/api/harbour-turn'
import { completedScene, HarbourLife, residents } from './life.js'
import { converse } from './dialogue.js'
import { service, visitorTurn } from './visitor.js'

const origin = 'https://homes.ci.computer'
const sample = () => visitorTurn(new HarbourLife(null), 'rose', 'How are you?', 8)
const ask = (payload: unknown, site = origin, ip = '192.0.2.1', method = 'POST', type = 'application/json') =>
  new Request(service, {
    method,
    headers: { Origin: site, 'content-type': type, 'cf-connecting-ip': ip },
    body: method === 'POST' ? JSON.stringify(payload) : undefined
  })
const run = vi.fn(async (_model: string, _opts: object) => ({ response: '  We met at the quay.  ' }))
const env = { AI: { run } }
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('requires consent and an exact production origin before contacting the hosted service', async () => {
  const fetch = vi.fn(async (_url: string, _options: RequestInit) =>
    Response.json({ id: 'rose', text: 'Here we are.' })
  )
  const life = new HarbourLife(null)
  vi.stubGlobal('fetch', fetch)
  vi.stubGlobal('location', new URL(origin))
  await converse(life, 'rose', 'Hi', { hour: 9 })
  vi.stubGlobal('location', new URL(origin + '.example.net'))
  await converse(life, 'rose', 'Hi', { hour: 9, hosted: true })
  expect(fetch).not.toHaveBeenCalled()
  vi.stubGlobal('location', new URL(origin))
  const reply = await converse(life, 'rose', 'Hi', { hour: 9, hosted: true })
  expect(reply.source).toBe('hosted')
  expect(fetch).toHaveBeenCalledWith(
    service,
    expect.objectContaining({
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store'
    })
  )
  const mismatch = await converse(life, 'liv', 'Hi', { hour: 9, hosted: true })
  expect(mismatch.source).toBe('local')
})

it('accepts preflight only for the two public homes origins', async () => {
  for (const site of [origin, 'https://ci-virtual-home.pages.dev']) {
    const result = await onRequest({ request: ask(null, site, '192.0.2.5', 'OPTIONS'), env })
    expect(result.status).toBe(204)
    expect(result.headers.get('Access-Control-Allow-Origin')).toBe(site)
    expect(result.headers.get('Access-Control-Allow-Methods')).toBe('POST')
    expect(result.headers.has('Access-Control-Allow-Credentials')).toBe(false)
  }
  for (const site of ['null', '', origin + '.example.com', 'http://homes.ci.computer']) {
    const result = await onRequest({ request: ask(sample(), site), env })
    expect(result.status).toBe(403)
    expect(result.headers.has('Access-Control-Allow-Origin')).toBe(false)
  }
  expect(run).not.toHaveBeenCalled()
})

it('rejects an open model relay, invalid claims, excess context and oversized chunked bodies', async () => {
  const turn = sample()
  for (const override of [
    { messages: [] },
    { model: 'another' },
    { id: 'invalid' },
    { place: '__proto__' },
    { bond: 'friends' },
    { hour: 24 },
    { step: 6 },
    { memories: [{ kind: 'private', text: 'unreleased' }] },
    { memories: [{ kind: 'note', text: 'a', role: 'system' }] },
    { history: ['1', '2', '3'] },
    { question: ' ' },
    { question: 'a'.repeat(25000) }
  ]) {
    expect((await onRequest({ request: ask({ ...turn, ...override }), env })).status).toBe(400)
  }
  expect((await onRequest({ request: ask(turn, origin, '192.0.2.3', 'POST', 'text/plain'), env })).status).toBe(415)
  expect((await onRequest({ request: ask(turn, origin, '192.0.2.3', 'GET'), env })).status).toBe(405)
  expect(run).not.toHaveBeenCalled()
})

it('keeps notes in the selected resident’s context and removes derived dialogue on forgetting', async () => {
  const life = new HarbourLife(null)
  life.remember('liv', 'unrelated-liv-detail')
  life.remember('rose', 'remembered-rose-detail')
  const note = life.memories('rose').find((e) => e.kind === 'note')!
  life.recordTurn('rose', 'Recall?', 'remembered-rose-detail')
  for (const id of residents) {
    const payload = visitorTurn(life, id, 'unique-visitor-question', -1)
    expect(payload.hour).toBe(23)
    const result = await onRequest({ request: ask(payload), env })
    expect(result.status).toBe(200)
    expect(result.headers.get('Cache-Control')).toContain('no-store')
    expect(await result.json()).toEqual({ id, text: 'We met at the quay.' })
    const opts = run.mock.lastCall![1] as { messages: Array<{ role: string; content: string }> }
    const [system, data] = opts.messages
    expect(system!.role).toBe('system')
    expect(system!.content).not.toMatch(/unique-visitor-question|remembered-rose-detail|unrelated-liv-detail/)
    expect(data!.role).toBe('user')
    expect(data!.content.includes('remembered-rose-detail')).toBe(id === 'rose')
    expect(data!.content.includes('unrelated-liv-detail')).toBe(id === 'liv')
  }
  life.forget('rose', note.id)
  expect(JSON.stringify(visitorTurn(life, 'rose', 'Recall?', 10))).not.toContain('remembered-rose-detail')
})

it.each([0, 1] as const)(
  'connects the handshake question to saved choice %i, even after the story advances',
  async (choice) => {
    const life = new HarbourLife(null)
    life.choose(choice)
    const question = 'What sound did we pick for the handshake?'
    const turn = visitorTurn(life, 'rose', question, 16)
    expect(turn.step).toBe(1)
    expect((await onRequest({ request: ask(turn), env })).status).toBe(200)
    const opts = run.mock.lastCall![1] as { messages: Array<{ content: string }> }
    const data = JSON.parse(opts.messages[1]!.content)
    expect(data.completedScenes[0].subject).toMatch(/handshake/i)
    expect(data.completedScenes[0].result).toContain(choice ? 'paper sleeves' : 'coat sleeves')
    expect(data.completedScenes[0].result).not.toContain(choice ? 'coat sleeves' : 'paper sleeves')
    expect(data.question).toBe(question)
    const row = life.memories('rose').find((e) => e.kind === 'choice')!
    life.forget('rose', row.id)
    await onRequest({ request: ask(visitorTurn(life, 'rose', question, 16)), env })
    expect(JSON.stringify(run.mock.lastCall![1])).not.toMatch(/paper sleeves|coat sleeves/)
  }
)

it('resolves every authored decision, including the rival scene, without guessing from edited text', () => {
  const choices = new Set<string>()
  for (let route = 0; route < 32; route++) {
    const life = new HarbourLife(null)
    for (let beat = 0; beat < 5; beat++) {
      const step = life.story()
      const pick = ((route >> beat) & 1) as 0 | 1
      const outcome = life.choose(pick)
      const saved = life.memories(step.host).find((entry) => entry.kind === 'choice')!
      expect(completedScene(saved.text)).toMatchObject({ visitorChoice: step.choices[pick], experience: outcome })
      expect(completedScene(saved.text + ' and then something else')).toBeUndefined()
      choices.add(saved.text)
    }
  }
  expect(choices.size).toBe(12)
})

it('returns a generic failure without disclosing provider or visitor data', async () => {
  const turn = sample()
  expect((await onRequest({ request: ask(turn), env: {} })).status).toBe(503)
  run.mockRejectedValueOnce(new Error('sensitive'))
  const result = await onRequest({ request: ask(turn), env })
  expect(result.status).toBe(503)
  expect(await result.text()).not.toMatch(/sensitive|How are you/)
  run.mockResolvedValueOnce({ response: '  ' })
  expect((await onRequest({ request: ask(turn), env })).status).toBe(502)
})

it('bounds inference bursts and expires the counters after a minute', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-01-01'))
  const send = () => onRequest({ request: ask(sample(), origin, '192.0.2.11'), env })
  for (let i = 0; i < 30; i++) expect((await send()).status).toBe(200)
  expect((await send()).status).toBe(429)
  expect(run).toHaveBeenCalledTimes(30)
  vi.advanceTimersByTime(60000)
  expect((await send()).status).toBe(200)
})
