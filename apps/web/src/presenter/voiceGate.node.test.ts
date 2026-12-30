import { expect, test } from 'vitest'
import { VoiceGate } from './voiceGate'

function gate() {
  const events: (Int16Array | string)[] = []
  const gate = new VoiceGate((v) => events.push(v))
  const feed = (level: number, n: number) => {
    const frame = Float32Array.from({ length: 128 }, (_, i) => Math.sin((2 * Math.PI * i) / 128) * level)
    for (let i = 0; i < n; i++) gate.process(frame)
  }
  return { events, gate, feed }
}
test('endpoints after a pause without sending room tone, transients or other adjacent samples', () => {
  const g = gate()
  g.feed(0.005, 300)
  g.feed(0.5, 5)
  g.feed(0, 130)
  expect(g.events).toEqual([])
  g.feed(0.12, 40)
  g.feed(0, 28)
  g.feed(0.12, 32)
  g.feed(0, 54)
  expect(g.events).toEqual(['onset'])
  g.feed(0, 1)
  expect(g.events[1]).toBeInstanceOf(Int16Array)
  expect(g.events[1].length).toBeLessThan(20500)
  g.feed(0.1, 80)
  expect(g.events).toHaveLength(2)
})
test('suppress low-level playback echo and resume on deliberate barge-in', () => {
  const g = gate()
  g.gate.mode('playing')
  g.feed(0.04, 200)
  expect(g.events).toEqual([])
  g.feed(0.12, 22)
  expect(g.events).toEqual(['onset'])
  g.gate.mode('listening')
  g.feed(0.12, 4)
  g.feed(0, 60)
  expect(g.events[1]).toBeInstanceOf(Int16Array)
})
test('a continuous overlength segment is discarded rather than submitted', () => {
  const g = gate()
  g.feed(0.08, 2500)
  expect(g.events).toEqual(['onset', 'limit'])
})

test('detects a clear synthetic voiced interruption within 64 ms, softer input takes the conservative path', () => {
  for (const [level, wait] of [
    [0.13, 8],
    [0.068, 21],
  ]) {
    const g = gate()
    g.gate.mode('playing')
    g.feed(level, wait - 1)
    expect(g.events).toEqual([])
    g.feed(level, 1)
    expect(g.events).toEqual(['onset'])
  }
})
test('playback gate rejects a burst, strong broadband interference and low residual echo', () => {
  const g = gate()
  g.gate.mode('playing')
  g.feed(0.8, 6)
  g.feed(0, 80)
  let seed = 58463
  for (let i = 0; i < 100; i++) {
    g.gate.process(
      Float32Array.from({ length: 128 }, () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
        return (seed / 2 ** 32 - 0.5) * 0.5
      }),
    )
  }
  g.feed(0, 80)
  g.feed(0.04, 160)
  expect(g.events).toEqual([])
})

test('the private balanced gate retains a short pause and emits just once at 344 ms', () => {
  const events: (Int16Array | string)[] = []
  const gate = new VoiceGate((value) => events.push(value), true)
  const feed = (level: number, chunks: number) => {
    const frame = new Float32Array(128).fill(level)
    for (let i = 0; i < chunks; i++) gate.process(frame)
  }
  feed(0.15, 40)
  feed(0, 38)
  feed(0.15, 22)
  feed(0, 42)
  expect(events).toEqual(['onset'])
  feed(0, 20)
  expect(events).toHaveLength(2)
  expect(events[1]).toBeInstanceOf(Int16Array)
  expect(events[1].length).toBe((40 + 38 + 22 + 10) * 128)
})
