import { describe, expect, it } from 'vitest'
import kitchen from './kitchen.room.json'
import {
  parseReplay,
  sampleReplay,
  compareVisits,
  answerQuestion,
  geoPosition,
  loadReplayFile,
  type RoomReplay
} from './shared'

describe('Scan → Memory → room viewers', () => {
  it('replays the simulated, owner-approved Kitchen pair from the Memory controller', () => {
    const pair = parseReplay(kitchen)
    const changes = compareVisits(pair)
    expect(changes.map((c) => [c.label, c.status])).toEqual([
      ['chair', 'moved'],
      ['lamp', 'earlier-only'],
      ['book', 'later-only'],
      ['table', 'stable']
    ])
    expect(changes[0].distanceM).toBeCloseTo(0.4)
    expect(answerQuestion(pair, 'What moved?')).toMatch(/0.40 m along \+X/)
    expect(answerQuestion(pair, 'What moved?')).not.toMatch(/east|west|north|south/)
    expect(geoPosition(pair.earlier, [0, 0, 0])).toBeNull()
    expect(answerQuestion(pair, 'Who took the lamp?')).toContain('cannot')
    expect(answerQuestion(pair, 'what was missing?')).toContain('cannot tell')
  })
  it('uses reviewed IDs even for two identical labels and a partial second walk', () => {
    const pair = sampleReplay()
    pair.later.objects = pair.later.objects.filter((o) => o.thingId !== 'seat-b')
    for (const visit of [pair.earlier, pair.later])
      for (const o of visit.objects) if (o.thingId.startsWith('seat-')) o.label = 'Chair'
    const changes = compareVisits(pair)
    expect(changes.find((c) => c.thingId === 'seat-b')?.status).toBe('earlier-only')
    expect(changes.find((c) => c.thingId === 'seat-a')?.distanceM).toBeCloseTo(Math.sqrt(13))
    expect(answerQuestion(pair, 'chair')).toContain('more than one')
    expect(answerQuestion(pair, 'where was it?', 'seat-a')).toContain('3.61 m')
  })
  it.each([
    [0.149, 'stable'],
    [0.15, 'moved'],
    [0.16, 'moved']
  ] as const)('classifies vertical displacement %s m', (delta, status) => {
    const pair = sampleReplay()
    pair.earlier.objects[0].position = [0, 0, 0]
    pair.later.objects[0].position = [0, delta, 0]
    expect(compareVisits(pair).find((c) => c.thingId === 'seat-a')?.status).toBe(status)
  })
  const invalid: Array<[string, (r: RoomReplay) => void]> = [
    [
      'wrong room',
      (r) => {
        r.later.areaId = 'another'
      }
    ],
    [
      'different world',
      (r) => {
        r.later.worldId = 'another'
      }
    ],
    [
      'alignment',
      (r) => {
        r.later.frame = 'another'
      }
    ],
    [
      'mixed simulation',
      (r) => {
        r.later.simulated = false
      }
    ],
    [
      'same session',
      (r) => {
        r.later.sessionId = r.earlier.sessionId
      }
    ],
    [
      'same scan',
      (r) => {
        r.later.scanId = r.earlier.scanId
      }
    ],
    [
      'bad date',
      (r) => {
        r.later.capturedAt = '2026-02-30T12:00:00Z'
      }
    ],
    [
      'out of order',
      (r) => {
        r.later.capturedAt = r.earlier.capturedAt
      }
    ],
    [
      'duplicate thing',
      (r) => {
        r.later.objects[1].thingId = r.later.objects[0].thingId
      }
    ],
    [
      'duplicate sighting',
      (r) => {
        r.later.objects[1].observationId = r.later.objects[0].observationId
      }
    ],
    [
      'nonfinite position',
      (r) => {
        r.later.objects[1].position[1] = Infinity
      }
    ],
    [
      'mismatched map origin',
      (r) => {
        r.earlier.origin!.lat += 1
      }
    ],
    [
      'origin withheld',
      (r) => {
        delete r.later.origin
      }
    ]
  ]
  it.each(invalid)('rejects %s', (_, change) => {
    const pair = sampleReplay()
    change(pair)
    expect(() => parseReplay(pair)).toThrow()
  })
  it('drops unrecognized media, session keys and credentials on import', () => {
    const input = sampleReplay()
    Object.assign(input, { secret: 'discard' })
    Object.assign(input.earlier, { signedUrl: 'discard' })
    Object.assign(input.earlier.objects[0], { media: 'discard' })
    expect(JSON.stringify(parseReplay(input))).not.toContain('discard')
  })
  it('refuses oversized files before reading the body', async () => {
    await expect(loadReplayFile({ size: 4 * 1024 * 1024 + 1 } as File)).rejects.toThrow(/4 MiB/)
  })
  it('projects across the antimeridian with north at negative z', () => {
    const visit = sampleReplay().earlier
    visit.origin = { lat: 0, lon: 179.999999 }
    const point = geoPosition(visit, [10, 1, -10])!
    expect(point.lat).toBeCloseTo(0.00009044, 7)
    expect(point.lon).toBeCloseTo(-179.9999112, 7)
  })
})
