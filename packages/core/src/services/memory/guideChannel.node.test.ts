import { describe, expect, it, vi } from 'vitest'
import { createDialogue, parsePlans, readDialogue, readPlans } from './guideChannel'
import type { Comparison } from './spatialVisits'
import type { Turn } from './guideDialogue'

const pair = {
  before: { visitId: 'a'.repeat(32), revision: 1 },
  after: { visitId: 'b'.repeat(32), revision: 2 },
  changes: [{ objectId: 'c'.repeat(32) }]
} as Comparison
const turn: Turn = {
  guide: 'june',
  id: '8fbbd2a9-3582-4c4b-90d0-47b34a5afbbe',
  question: 'Where were we?',
  answer: 'At this marker.',
  record: 'a',
  objectId: pair.changes[0].objectId
}
const plan = {
  outlines: [
    [
      [0, 0],
      [1, 0],
      [1, 1]
    ]
  ],
  walls: [],
  openings: []
}
const file = { schema: 'companion.floor-plans.v1', visits: [pair.before, pair.after], plans: [plan, plan] }
const json = (v: unknown) => new File([JSON.stringify(v)], 'plans.json')

describe('private guide thread', () => {
  it('binds imported plans to the selected IDs, order and revisions', async () => {
    await expect(readPlans(json(file), pair)).resolves.toEqual(file.plans)
    await expect(readPlans(json({ ...file, visits: [pair.after, pair.before] }), pair)).rejects.toThrow()
    await expect(
      readPlans(json({ ...file, visits: [{ ...pair.before, revision: 7 }, pair.after] }), pair)
    ).rejects.toThrow()
    for (const bad of [
      { ...plan, latitude: 42 },
      { ...plan, openings: [[1, 2, 3, Infinity]] },
      { ...plan, outlines: [new Array(4)] },
      { ...plan, walls: new Array(257).fill([0, 0, 1, 2]) }
    ])
      expect(() => parsePlans([plan, bad])).toThrow()
  })
  it('rejects poisoned, duplicated, oversized and unrelated history', () => {
    const state = { version: 1, turns: [turn] }
    expect(readDialogue(state, pair)).toEqual(state)
    for (const bad of [
      { ...state, grant: 'private' },
      { ...state, version: -1 },
      { ...state, turns: [turn, turn] },
      ...[
        { ...turn, question: '\u202ehidden' },
        { ...turn, objectId: 'd'.repeat(32) },
        { ...turn, guide: 'other' },
        { ...turn, answer: 'x'.repeat(2001) },
        { ...turn, token: 'unknown' }
      ].map((t) => ({ ...state, turns: [t] }))
    ])
      expect(() => readDialogue(bad, pair)).toThrow()
  })
  it('correlates application receipts and drops outstanding work at revocation', async () => {
    const postMessage = vi.fn()
    let active = true
    const channel = createDialogue({ guide: 'oscar' }, pair, { postMessage } as unknown as MessagePort, () => active)
    const read = channel.api.request({ action: 'read' })
    const other = channel.api.request({ action: 'clear', version: 1 })
    const { id } = postMessage.mock.calls[0][0]
    expect(postMessage.mock.calls[0][0]).toEqual({ type: 'companion.dialogue.request.v1', action: 'read', id })
    const state = { version: 1, turns: [turn] }
    channel.receive({ type: 'companion.dialogue.response.v1', id, state })
    await expect(read).resolves.toEqual(state)
    active = false
    channel.close()
    await expect(other).rejects.toThrow()
    await expect(channel.api.request({ action: 'read' })).rejects.toThrow()
    expect(postMessage).toHaveBeenCalledTimes(2)
  })
})
