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
