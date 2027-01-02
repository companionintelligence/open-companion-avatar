import assert from 'node:assert/strict'
import { test } from 'vitest'
import { measurePictures } from './measure-host-call.mjs'

const id = 'turn'
const frame = (sample, source = 'flash') => ({ event: 'portrait', id, sample, source })
const speech = (seq, offset, length) => ({
  event: 'speech',
  id,
  seq,
  offset,
  rate: 24000,
  pcm: Buffer.alloc(length * 2).toString('base64'),
})

test('joins lookahead to later phrase clocks, reanchoring the grid after a partial frame', () => {
  const turn = measurePictures()
  for (const packet of [
    frame(0),
    { ...frame(1), id: 'stale' },
    speech(0, 0, 995),
    frame(960, 'pocket'),
    frame(995),
    frame(1955),
    speech(1, 995, 1920),
    { event: 'portrait' },
  ])
    turn.receive(packet)
  const result = turn.report(id, [100, 160], 120)
  assert.equal(result.frames, 4)
  assert.equal(result.flash, 3)
  assert.equal(result.pocket, 1)
  assert.equal(result.firstFlashSample, 0)
  assert.equal(result.firstFlashMs, -20)
  assert.equal(result.flashGrid.expected, 4)
  assert.equal(result.flashGrid.exact, 3)
  assert.equal(result.flashGrid.offGrid, 0)
  assert.equal(result.flashGrid.steps, 1)
  assert.equal(result.flashGrid.steps960, 1)
  assert.deepEqual(
    result.flashGrid.phrases.map(({ offset, exact }) => [offset, exact]),
    [
      [0, 1],
      [995, 2],
    ]
  )
})

test('measures the first tagged flash against the actual later Web Audio start including gaps', () => {
  const turn = measurePictures()
  for (const packet of [
    speech(0, 0, 2400),
    frame(100, 'pocket'),
    frame(3360),
    speech(1, 2400, 3000),
    frame(4325),
    frame(5400),
  ])
    turn.receive(packet)
  const result = turn.report(id, [100, 320], 110)
  assert.equal(result.firstFlashSample, 3360)
  assert.equal(result.firstFlashMs, 250)
  assert.equal(result.flashGrid.exact, 1)
  assert.equal(result.flashGrid.offGrid, 1)
  assert.equal(result.flashGrid.maxErrorSamples, 5)
  assert.equal(result.flashGrid.outside, 1)
  assert.equal(result.flashGrid.steps, 1)
  assert.equal(result.flashGrid.steps960, 0)
})

test('an all-Pocket reply never reports a flash time or exact frames', () => {
  const turn = measurePictures()
  turn.receive(speech(0, 0, 961))
  turn.receive({ event: 'portrait', id, sample: 0 })
  const result = turn.report(id, [100], 115)
  assert.equal(result.pocket, 1)
  assert.equal(result.flash, 0)
  assert.equal(result.firstFlashSample, null)
  assert.equal(result.firstFlashMs, null)
  assert.equal(result.flashGrid.exact, 0)
  assert.equal(result.flashGrid.expected, 2)
})

test('paint delay matches the audible clock across phrase gaps and excludes other calls', () => {
  const turn = measurePictures()
  turn.receive(speech(0, 0, 1920))
  turn.receive(speech(1, 1920, 1440))
  const drawn = [
    { id, sample: 960, at: 1.052 },
    { id, sample: 1920, at: 2.01 },
    { id, sample: 2880, at: 2.065 },
    { id: 'old', sample: 0, at: 3 },
  ]
  assert.deepEqual(turn.paint(id, [1, 2], drawn), { count: 3, medianMs: 12, p95Ms: 25, maxMs: 25 })
  assert.throws(() => turn.paint(id, [1], drawn))
  assert.throws(() => turn.paint(id, [1, 2], []))
})
