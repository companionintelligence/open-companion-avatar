import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { needsInterpretation, replyToGuide } from './guideDialogue'
import { openGuideLanguage } from './guideLanguage'
import type { Comparison, Visit } from './spatialVisits'

const create = vi.fn(),
  terminate = vi.fn()
vi.mock('@mlc-ai/web-llm', () => ({
  hasModelInCache: async () => false,
  CreateWebWorkerMLCEngine: async () => ({ chat: { completions: { create } } })
}))
function visit(id: string): Visit {
  return {
    visitId: id,
    roomId: 'private-room',
    placeId: 'private-place',
    placeName: 'private location',
    frameId: 'private-frame',
    roomName: 'Workshop · upload times',
    aligned: true,
    revision: 1,
    observedAt: id === 'one' ? '2025-01-01T11:00:00Z' : '2025-01-02T11:00:00Z',
    objects: ['Lamp', 'Table'].map((label, i) => ({
      objectId: 'private-' + i,
      confirmed: true,
      label,
      accuracyM: null,
      positionM: [i * 2 + (id === 'two' ? 0.06 : 0), 0, 0],
      evidenceId: null
    }))
  }
}
const before = visit('one'),
  after = visit('two')
const pair: Comparison = {
  before,
  after,
  changes: before.objects.map((o) => ({ objectId: o.objectId, label: o.label, status: 'unverified', distanceM: 0.06 }))
}
const question = 'What do these views have in common?'
function plan(goal: string, point = 0, second = 0, topic = 'none') {
  create.mockResolvedValueOnce({ choices: [{ message: { content: JSON.stringify({ goal, point, second, topic }) } }] })
}
const session = (controller = new AbortController()) => openGuideLanguage({ consent: true, signal: controller.signal })
describe('room language session', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', { gpu: { requestAdapter: async () => ({ features: new Set(['shader-f16']) }) } })
    vi.stubGlobal(
      'Worker',
      class extends EventTarget {
        terminate = terminate
      }
    )
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetAllMocks()
  })
  it('requires opt-in and a compatible adapter', async () => {
    await expect(openGuideLanguage({ signal: new AbortController().signal, consent: false as true })).rejects.toThrow()
    vi.stubGlobal('navigator', {})
    await expect(session()).rejects.toThrow(/WebGPU/)
  })
  it('guards against downloading a new model when storage is full', async () => {
    vi.stubGlobal('navigator', { ...navigator, storage: { estimate: async () => ({ quota: 900, usage: 890 }) } })
    await expect(session()).rejects.toThrow(/storage/)
  })
  it('uses numbered choices, returns evidence and a grounded follow-up', async () => {
    const local = await session()
    plan('coverage', 1, 0, 'memories')
    const result = await local.reply(pair, 'iris', question, [])
    expect(result.answer).toMatch(/2 of 2.*Lamp.*Upload times.*Lamp.*bring to mind/)
    expect(create.mock.calls[0][0].messages[1].content).not.toContain('private-')
    expect(create.mock.calls[0][0].response_format.type).toBe('json_object')
  })
  it('measures from current observations and retains unknown accuracy', async () => {
    const local = await session()
    plan('distance', 1, 2)
    expect((await local.reply(pair, 'june', 'Could you gauge the span?', [])).answer).toMatch(
      /2.00 m.*accuracy is unknown.*Upload times/
    )
    plan('compare', 1)
    expect((await local.reply(pair, 'oscar', 'Any displacement?', [])).answer).toMatch(
      /6.0 cm.*can’t confirm movement.*Upload times/
    )
  })
  it('preserves direct evidence, uncertainty, identity and urgent safeguards', async () => {
    const local = await session()
    for (const prompt of [
      'Are you human?',
      'I want to kill myself',
      'What moved?',
      'Is the lamp on right now?',
      'Remember I moved the lamp.'
    ]) {
      const expected = replyToGuide(pair, 'june', prompt, [])
      expect(needsInterpretation(expected)).toBe(false)
      expect(await local.reply(pair, 'june', prompt, [])).toEqual(expected)
    }
    expect(create).not.toHaveBeenCalled()
  })
  it('rejects unsupported claims, invented labels and invalid output', async () => {
    const local = await session()
    plan('Lamp definitely moved', 1)
    plan('compare', 99)
    plan('coverage', 1, 0, 'This is a fact')
    create.mockResolvedValueOnce({ choices: [{ message: { content: 'not JSON' } }] })
    for (let i = 0; i < 4; i++)
      expect(await local.reply(pair, 'iris', question, [])).toEqual(replyToGuide(pair, 'iris', question, []))
    expect(create).toHaveBeenCalledTimes(4)
  })
  it('aborts in-flight work and drops a closed session', async () => {
    const stop = new AbortController()
    const local = await session(stop)
    create.mockReturnValueOnce(new Promise(() => {}))
    const result = local.reply(pair, 'iris', question, [])
    stop.abort()
    expect(await result).toEqual(replyToGuide(pair, 'iris', question, []))
    await local.reply(pair, 'iris', question, [])
    expect(terminate).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledTimes(1)
  })
})
