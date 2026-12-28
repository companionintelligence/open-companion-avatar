import { describe, expect, it } from 'vitest'
import { analyzeAlignment } from './visitAlignment'
import { parseVisitSelection, parseComparison } from './spatialVisits'
import { answerVisitQuestion, visitPrompts } from './visitQuestions'

type Vec = [number, number, number]
const id = (n: number) => n.toString(16).padStart(32, '0')
const targets: Vec[] = [
  [1, 1, 2],
  [0, 0, 0],
  [2, 0, 0],
  [0, 2, 0],
  [3, 0, 2],
  [1, 1, 3],
  [3, 3, 1]
]
function record(second: boolean, positions: Vec[], accuracyM: number | null = 0.02, shared = false) {
  return {
    visitId: id(second ? 1 : 2),
    observedAt: second ? '2026-03-08T09:00:00Z' : '2026-03-01T09:00:00Z',
    roomId: id(3),
    placeId: id(4),
    roomName: 'Studio',
    placeName: 'Lab',
    revision: 1,
    aligned: shared,
    frameId: id(shared || second ? 5 : 6),
    objects: positions.map((positionM, i) => ({
      objectId: id(i + 7),
      label: i === 0 ? 'Drill' : 'Mark ' + i,
      confirmed: true,
      earth: null,
      evidenceId: null,
      positionM,
      accuracyM
    }))
  }
}
const pair = (...visits: ReturnType<typeof record>[]) => parseVisitSelection({ schema: 'companion.visits.v1', visits })
const camera = ([x, y, z]: Vec): Vec => [y + 2, 5 - x, z - 3]
const moved = targets.map((p, i) => camera(i ? p : [1.75, 1, 2]))

describe('local alignment and Oscar’s evidence', () => {
  it('fits only the other landmarks and leaves both source records and the v1 verdict untouched', () => {
    const a = record(false, targets)
    const b = record(true, moved)
    b.objects.reverse()
    const result = pair(a, b)
    const snapshot = structuredClone(result)
    const fit = analyzeAlignment(result.before, result.after)
    expect(fit).toMatchObject({ mode: 'automatic', matched: 7, inliers: 6 })
    expect(fit.rmsM).toBeCloseTo(0)
    expect(fit.points[0]).toMatchObject({ status: 'estimated', distanceM: expect.closeTo(0.75) })
    for (const prompt of ['What moved?', 'What moved between my studio visits?', 'How far did the drill move?']) {
      const reply = answerVisitQuestion(result, prompt)
      expect(reply.text).toMatch(/Possible movement.*75.0 cm/)
      expect(reply.text).toContain('6 of 7 matched landmarks')
      expect(reply.text).not.toMatch(/Drill moved|Mark [1-6]/)
      expect(reply.sources).toContain(id(7))
    }
    expect(result).toEqual(snapshot)
    expect(result.changes.every((c) => c.status === 'unverified' && c.distanceM === null)).toBe(true)
    expect(() =>
      parseComparison(
        { ...result, changes: result.changes.map((c) => ({ ...c, status: 'moved', distanceM: 0.75 })) },
        a,
        b
      )
    ).toThrow()
  })
  it('does not claim motion from camera pose, missing accuracy or an uncertain fit', () => {
    const a = record(false, targets)
    for (const b of [record(true, targets.map(camera)), record(true, moved, null), record(true, moved, 0.5)]) {
      const answer = answerVisitQuestion(pair(a, b), 'Did my drill move?')
      expect(answer.text).toContain('I can’t confirm movement.')
      expect(answer.text).not.toMatch(/moved|Possible movement/)
      expect(answer.sources).toEqual([id(7)])
    }
  })
  it('declines ambiguous, sparse and collinear evidence without using the raw distance', () => {
    const line = targets.map((_, i): Vec => [i, 0, 0])
    const scaled = targets.map(([x, y, z]): Vec => [2 * x, 2 * y, 2 * z])
    for (const [a, b, reason] of [
      [targets, scaled, 'reliable alignment'],
      [line, line.map(camera), 'well-spaced'],
      [targets.slice(0, 3), moved.slice(0, 3), 'well-spaced']
    ] as const) {
      const result = pair(record(false, a), record(true, b))
      for (const prompt of ['What changed?', 'Did the drill move?']) {
        const reply = answerVisitQuestion(result, prompt)
        expect(reply.text).toContain(reason)
        expect(reply.text).not.toMatch(/\d (?:cm|m)\b|moved/)
      }
    }
  })
  it('respects the shared frame and reports only neutral measured gaps for uploads without accuracy', () => {
    const a = record(false, targets.slice(0, 3), null, true)
    const b = record(
      true,
      [
        [1.076, 1, 2],
        [0, 0, 0.013],
        [2, 0.119, 0]
      ],
      null,
      true
    )
    a.roomName = b.roomName = 'Studio · upload times'
    const result = pair(a, b)
    const summary = answerVisitQuestion(result, 'What moved between my studio visits?')
    expect(summary.text).toMatch(/Mark 2 11.9 cm.*Drill 7.6 cm.*Mark 1 1.3 cm/)
    expect(summary.text).toContain('unknown accuracy')
    const reply = answerVisitQuestion(result, 'Did the drill move?')
    expect(reply.text).toContain('Recorded positions differ by 7.6 cm. Measurement accuracy is unknown.')
    expect(reply.sources).toEqual([id(7)])
    for (const { text } of [summary, reply]) {
      expect(text).toContain('in what order')
      expect(text).not.toMatch(/moved|earlier|later|latest|last recorded|Possible movement/)
    }
  })
  it('excludes unconfirmed identities, different rooms and duplicate object IDs', () => {
    const a = record(false, targets)
    const b = record(true, moved)
    b.objects[0].confirmed = false
    const response = answerVisitQuestion(pair(a, b), 'Did the drill move?')
    expect(response.text).not.toContain('75.0')
    expect(analyzeAlignment(a, { ...b, roomId: id(14) }).points).toEqual([])
    expect(analyzeAlignment(a, { ...b, objects: [...b.objects, b.objects[1]] }).points).toEqual([])
  })
})

describe('local tour follow-ups', () => {
  it('ranks only allowed positions, explains uncertainty and keeps upload order unknown', () => {
    const a = record(
      false,
      [
        [0, 0, 0],
        [1, 1, 1]
      ],
      null,
      true
    )
    const b = record(
      true,
      [
        [0.09, 0, 0],
        [1.03, 1, 1]
      ],
      null,
      true
    )
    a.roomName = b.roomName = 'Studio · upload times'
    for (const v of [a, b]) v.objects[0].label = 'Refrigerator · door'
    const result = pair(a, b)
    for (const prompt of ['What moved most?', visitPrompts[0].question]) {
      const reply = answerVisitQuestion(result, prompt)
      expect(reply.sources).toEqual([id(7)])
      expect(reply.text).toMatch(/Refrigerator.*9.0 cm.*unknown.*in what order/)
      expect(reply.text).not.toContain('Mark 1')
    }
    expect(answerVisitQuestion(result, 'Did my fridge move?').sources).toEqual([id(7)])
    expect(answerVisitQuestion(result, visitPrompts[1].question).text).toMatch(
      /below 15 cm.*accuracy.*in what order/
    )
    expect(answerVisitQuestion(result, visitPrompts[2].question).text).toMatch(
      /same room coordinates.*accuracy.*in what order/
    )
    const scoped = answerVisitQuestion({ ...result, changes: result.changes.slice(1) }, 'Biggest gap')
    expect(scoped.sources).toEqual([id(8)])
    expect(scoped.text).not.toContain('Refrigerator')
  })
  it('preserves ties, excludes unconfirmed observations and avoids inventing movement', () => {
    const a = record(
      false,
      [
        [0, 0, 0],
        [1, 1, 1],
        [3, 5, 1]
      ],
      0.01,
      true
    )
    const b = record(
      true,
      [
        [0.5, 0, 0],
        [1.5, 1, 1],
        [8, 5, 1]
      ],
      0.01,
      true
    )
    b.objects[2].confirmed = false
    const result = pair(a, b)
    const response = answerVisitQuestion(result, 'Which object moved the most?')
    expect(response.sources).toEqual([id(7), id(8)])
    expect(response.text).toContain('Drill, Mark 1')
    expect(response.text).not.toContain('Mark 2')
    expect(answerVisitQuestion(result, 'Which point changed most?').text).toContain('50.0 cm')
  })
  it('withholds a raw distance without registration and keeps an automatic fit provisional', () => {
    const sparse = pair(record(false, targets.slice(0, 2)), record(true, moved.slice(0, 2)))
    expect(answerVisitQuestion(sparse, 'Largest gap').text).toContain('well-spaced')
    expect(answerVisitQuestion(sparse, 'How should I scan this room next time?').text).toContain(
      'four fixed points'
    )
    const registered = pair(record(false, targets), record(true, moved))
    expect(answerVisitQuestion(registered, 'How sure are you?').text).toMatch(/6 of 7.*clues/)
    expect(answerVisitQuestion(registered, 'Largest gap').text).toMatch(/75.0 cm.*estimated/)
    expect(answerVisitQuestion(registered, 'Largest gap and my private messages').sources).toEqual([])
  })
})
