import { expect, it, vi } from 'vitest'
import { parseComparison, readVisitFile } from './spatialVisits'

const item = {
  objectId: '5'.repeat(32),
  label: 'Drill',
  confirmed: true,
  accuracyM: 0.1,
  evidenceId: '6'.repeat(32),
  positionM: [0, 0, 0],
  earth: { lat: 19, lng: 8, approximate: true, accuracyM: null }
}
const earlier = {
  placeId: '1'.repeat(32),
  placeName: 'Workshop',
  roomId: '2'.repeat(32),
  roomName: 'Storage',
  visitId: '3'.repeat(32),
  observedAt: '2026-12-21T10:00:00.000Z',
  revision: 1,
  aligned: true,
  frameId: '4'.repeat(32),
  objects: [item]
}
const later = {
  ...earlier,
  visitId: '7'.repeat(32),
  observedAt: '2026-12-25T10:00:00.000Z',
  objects: [{ ...item, label: 'Cordless drill', positionM: [0, 2, 0] }]
}
const schema = 'companion.visits.v1'
const review = (visits: unknown[], extra = {}) =>
  readVisitFile(new File([JSON.stringify({ schema, visits, ...extra })], 'private.json'))

it.each([
  [0.149, 0.01, 'within_error'],
  [0.15, 0.01, 'moved'],
  [0.2, 0.1, 'within_error'],
  [0.201, 0.1, 'moved'],
  [2, null, 'unverified']
] as const)(
  'compares %s metres at %s m accuracy using exactly the same thresholds as Memory',
  async (x, error, status) => {
    const result = await review([
      earlier,
      { ...later, objects: [{ ...later.objects[0], positionM: [x, 0, 0], accuracyM: error }] }
    ])
    expect(result.changes).toEqual([
      { objectId: item.objectId, label: 'Cordless drill', status, distanceM: error === null ? null : x }
    ])
    expect(result.before.objects[0]).not.toHaveProperty('earth')
    expect(parseComparison(result, result.before, result.after)).toEqual(result)
  }
)

it('never infers identity or movement from a name, unconfirmed match, unaligned frame or absent position', async () => {
  const other = 'd'.repeat(32)
  for (const fields of [
    { aligned: false },
    { frameId: other },
    { objects: [{ ...item, confirmed: false }] },
    { objects: [{ ...item, positionM: null }] }
  ]) {
    expect((await review([earlier, { ...later, ...fields }])).changes[0]).toMatchObject({
      status: 'unverified',
      distanceM: null
    })
  }
  const result = await review([earlier, { ...later, objects: [{ ...item, objectId: other }] }])
  expect(result.changes.map((c) => c.status)).toEqual(['only_before', 'only_after'])
})

it('rejects fabricated changes, extraneous fields, invalid time or location, duplicate IDs and oversized files', async () => {
  for (const patch of [
    { observedAt: '2026-02-30T10:00:00Z' },
    { roomId: '8'.repeat(32) },
    { visitId: earlier.visitId },
    { revision: 2147483648 },
    { objects: [item, item] },
    { objects: [{ ...item, earth: { ...item.earth, lat: 91 } }] },
    { objects: [{ ...item, accuracyM: -1 }] },
    { objects: [{ ...item, label: '  Drill' }] },
    { extra: 'unexpected' }
  ]) {
    await expect(review([earlier, { ...later, ...patch }])).rejects.toThrow()
  }
  await expect(review([later, earlier])).rejects.toThrow()
  await expect(review([earlier])).rejects.toThrow()
  await expect(review([earlier, later], { changes: [] })).rejects.toThrow()
  await expect(review([earlier, later], { schema: 'companion.room-replay/1' })).rejects.toThrow()
  const text = vi.fn()
  await expect(readVisitFile({ size: 1024 * 1024 + 1, text } as unknown as File)).rejects.toThrow()
  expect(text).not.toHaveBeenCalled()
})
