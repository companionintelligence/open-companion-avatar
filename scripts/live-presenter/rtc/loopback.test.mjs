import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openLocalLink, readStamp, stamp, summarize } from './loopback.mjs'

function canvas() {
  const data = new Uint8ClampedArray(120 * 24 * 4)
  return {
    getImageData() {
      return { data }
    },
    fillRect(x, y, w, h) {
      for (let row = y; row < y + h; row++) {
        const start = (row * 120 + x) * 4
        data.fill(this.fillStyle === 'white' ? 209 : 22, start, start + w * 4)
      }
    },
  }
}

test('all 255 frame labels survive paired low-contrast coding', () => {
  const ctx = canvas()
  for (let i = 1; i <= 255; i++) {
    stamp(ctx, i)
    assert.equal(readStamp(ctx), i)
  }
  assert.throws(() => stamp(ctx, 0), /Invalid sequence/)
  assert.throws(() => stamp(ctx, 256), /Invalid sequence/)
})

test('damaged sentinels and low contrast pairs do not count as displayed frames', () => {
  const ctx = canvas()
  assert.equal(readStamp(ctx), null)
  stamp(ctx, 51)
  ctx.fillStyle = 'black'
  ctx.fillRect(0, 0, 12, 12)
  assert.equal(readStamp(ctx), null)
  stamp(ctx, 51)
  ctx.fillStyle = 'white'
  ctx.fillRect(108, 0, 12, 12)
  ctx.fillStyle = 'black'
  ctx.fillRect(108, 12, 12, 12)
  assert.equal(readStamp(ctx), null)
})

test('frame accounting distinguishes misses, bad clocks, repeats and reordering', () => {
  const samples = [
    [3, 11, 21],
    [2, 10, 25],
    [3, 11, 28],
    [5, 25, 85],
    [0, 25, 90],
    [4, 110, 91],
    [6, undefined, 95],
    [7, 105, 115],
  ]
  assert.deepEqual(
    summarize(
      6,
      samples.map(([index, sent, received]) => ({ index, sent, received })),
    ),
    {
      total: 6,
      distinct: 3,
      missing: [1, 4, 6],
      repeats: 1,
      invalid: 4,
      outOfOrder: 1,
      firstMs: null,
      p50Ms: 15,
      p95Ms: 60,
      maxMs: 60,
    },
  )
  assert.throws(() => summarize(2, []), /No verified/)
  assert.equal(summarize(1, [{ index: 1, sent: 0, received: 5 }]).firstMs, 5)
})

test('reject unknown codecs and out-of-range bitrates before starting a peer', async () => {
  await assert.rejects(openLocalLink(null, 'bogus'), /Unknown format/)
  await assert.rejects(openLocalLink(null, 'H264', 0), /Bad bitrate/)
})
