import assert from 'node:assert/strict'
import { test } from 'node:test'
import { attachPortrait, Playout, nextCaptureAt, writePortrait, readPortrait } from './remote-portrait.mjs'

function picture() {
  return {
    closed: 0,
    close() {
      this.closed++
    },
  }
}
function packetCanvas() {
  const bytes = new Uint8ClampedArray(448 * 32)
  return {
    canvas: { width: 448, height: 480 },
    drawImage() {},
    fillRect(x, y, w, h) {
      for (let i = y; i < Math.min(y + h, 32); i++)
        bytes.fill(this.fillStyle === 'white' ? 236 : 18, i * 448 + x, i * 448 + x + w)
    },
    getImageData(x, y, w, h) {
      const data = new Uint8ClampedArray(w * h * 4)
      for (let i = 0; i < h; i++)
        for (let j = 0; j < w; j++) data[4 * (i * w + j)] = bytes[(i + y) * 448 + j + x]
      return { data }
    },
  }
}
function online() {
  const p = new Playout(5)
  p.accept({ tag: 5, probe: 0 })
  p.accept({ tag: 5, probe: 1 })
  assert.ok(p.ready)
  return p
}
function fill(p, index, n) {
  const saved = []
  for (let seq = index; seq < index + n; seq++) {
    const img = picture()
    assert.ok(p.accept({ tag: 5, index: seq }, img))
    saved.push(img)
  }
  return saved
}

test('identity survives the byte boundary and strips malformed or preflight pictures', () => {
  const canvas = packetCanvas()
  for (const index of [0, 1, 252, 253, 254, 280, 804, 1499]) {
    writePortrait(canvas, 254, index, {})
    assert.deepEqual(readPortrait(canvas), { tag: 254, index })
  }
  writePortrait(canvas, 3, 51)
  assert.deepEqual(readPortrait(canvas), { tag: 3, probe: 51 })
  canvas.fillStyle = 'black'
  canvas.fillRect(132, 0, 12, 24)
  assert.equal(readPortrait(canvas), null)
  assert.throws(() => writePortrait(canvas, 255, 0, {}))
  assert.throws(() => writePortrait(canvas, 3, 1500, {}))
  assert.throws(() => new Playout(0))
})
test('preflight requires two distinct markers from the active utterance', () => {
  const p = new Playout(15)
  for (const tag of [15, 12, 15]) p.accept({ tag, probe: 0 })
  assert.ok(!p.ready)
  const stale = picture()
  assert.equal(p.accept({ tag: 15, index: 0 }, stale), false)
  assert.equal(stale.closed, 1)
  p.accept({ tag: 15, probe: 1 })
  assert.ok(p.ready)
})
test('early or repeated packets cannot replace the face or grow its queue', () => {
  const p = online()
  fill(p, 0, 2)
  for (const meta of [
    { tag: 7, index: 0 },
    { tag: 5, index: 15 },
    { tag: 5, index: 1 },
    { tag: 5, index: -1 },
    null,
  ]) {
    const s = picture()
    assert.ok(!p.accept(meta, s))
    assert.equal(s.closed, 1)
  }
  assert.equal(p.tick(0, assert.fail), false)
  fill(p, 2, 1)
  const rendered = []
  assert.equal(
    p.tick(8, (_, i) => rendered.push(i)),
    true,
  )
  assert.deepEqual(rendered, [0])
  p.close()
  assert.ok(!p.ready)
})
test('outage recovers at current speech PTS and rejects late packets without rewinding', () => {
  const p = online()
  const saved = fill(p, 0, 4)
  const shown = []
  const tick = (t) => p.tick(t, (_, i) => shown.push(i))
  for (const ms of [0, 40, 80, 120, 160]) assert.ok(tick(ms))
  assert.ok(!tick(200))
  assert.ok(!tick(400))
  const stale = picture()
  assert.ok(!p.accept({ tag: 5, index: 5 }, stale))
  assert.equal(stale.closed, 1)
  saved.push(...fill(p, 10, 4))
  assert.ok(tick(400))
  assert.ok(tick(360))
  assert.deepEqual(shown, [0, 1, 2, 3, 10])
  p.close()
  p.close()
  assert.ok(saved.every((frame) => frame.closed === 1))
  assert.equal(tick(440), false)
  const late = picture()
  assert.equal(p.accept({ tag: 5, index: 11 }, late), false)
  assert.equal(late.closed, 1)
})
test('faulty paint and invalid clocks leave local animation available', () => {
  for (const clock of [0, NaN, -1, 60000]) {
    const p = online()
    const saved = fill(p, 0, 6)
    assert.equal(
      p.tick(clock, () => {
        throw Error('lost')
      }),
      false,
    )
    assert.ok(saved.every((frame) => frame.closed === 1))
    assert.ok(p.closed)
  }
})
test('unsupported callback browser leaves the remote layer hidden', () => {
  const video = { removeEventListener() {} }
  const canvas = { hidden: false }
  const layer = attachPortrait(video, canvas, 1)
  assert.equal(layer.tick(10), null)
  assert.ok(canvas.hidden && layer.closed)
})
test('burst pacer skips obsolete frames, caps encoder rate and bounds lookahead', () => {
  assert.equal(nextCaptureAt(0, 450, null), null)
  assert.equal(nextCaptureAt(48, 1810, 1734), 1810)
  assert.equal(nextCaptureAt(49, 1820, 1810), 1847)
  assert.equal(nextCaptureAt(100, 3700, 3650), 3770)
  assert.equal(nextCaptureAt(100, 3950, 3940), null)
  assert.throws(() => nextCaptureAt(-1, 450, null))
  assert.throws(() => nextCaptureAt(42, NaN, null))
})

test('unavailable frame ceilings are rejected before the browser creates peers', async () => {
  const { openLocalLink } = await import('./loopback.mjs')
  await assert.rejects(openLocalLink(null, 'H264', 2500000, 1), /Bad frame rate/)
})
