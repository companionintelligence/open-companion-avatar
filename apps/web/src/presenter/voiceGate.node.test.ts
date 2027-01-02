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
      })
    )
  }
  g.feed(0, 80)
  g.feed(0.04, 160)
  expect(g.events).toEqual([])
})

test('an opted-in pause snapshot matches the final samples unless speech resumes', () => {
  const snapshots: Int16Array[] = []
  const events: (Int16Array | string)[] = []
  const gate = new VoiceGate(
    (v) => events.push(v),
    (samples) => snapshots.push(samples)
  )
  const feed = (sample: number, frames: number) => {
    for (let i = 0; i < frames; i++) gate.process(new Float32Array(128).fill(sample))
  }
  feed(0.2, 60)
  feed(0, 26)
  expect(snapshots).toHaveLength(0)
  feed(0, 15)
  expect(snapshots).toHaveLength(1)
  expect(events).toEqual(['onset'])
  feed(0.15, 45)
  feed(0, 55)
  expect(snapshots).toHaveLength(2)
  expect(snapshots[0].length).toBeLessThan(snapshots[1].length)
  expect(events[1]).toEqual(snapshots[1])
})

test('the host can prepare speech at the end of the retained tail and revoke on the first resumed sound', () => {
  const events: (Int16Array | string)[] = []
  const gate = new VoiceGate(
    (value) => events.push(value),
    () => events.push('draft'),
    () => events.push('resume')
  )
  const feed = (s: number, n: number) => {
    for (let i = 0; i < n; i++) gate.process(new Float32Array(128).fill(s))
  }
  feed(0.14, 60)
  feed(0, 9)
  expect(events).toEqual(['onset'])
  feed(0, 1)
  expect(events).toEqual(['onset', 'draft'])
  feed(0.11, 50)
  feed(0, 54)
  expect(events).toEqual(['onset', 'draft', 'resume', 'draft'])
  feed(0, 1)
  expect(events[4]).toBeInstanceOf(Int16Array)
})

test('brief articulation gaps do not spend the final low latency draft', () => {
  const clips: Int16Array[] = []
  const finished: Int16Array[] = []
  const gate = new VoiceGate(
    (value) => {
      if (value instanceof Int16Array) finished.push(value)
    },
    (clip) => clips.push(clip),
    () => {}
  )
  const feed = (s: number, n: number) => {
    for (let i = 0; i < n; i++) gate.process(new Float32Array(128).fill(s))
  }
  feed(0.14, 40)
  feed(0, 15)
  feed(0.12, 135)
  // Short gap before the last consonant of “night”.
  feed(0, 10)
  expect(clips).toHaveLength(1)
  feed(0.07, 5)
  feed(0, 12)
  expect(clips).toHaveLength(2)
  expect(finished).toHaveLength(0)
  feed(0, 43)
  expect(finished).toEqual([clips[1]])
})

test('a full new stretch of speech can use the last preview at 80 ms without shortening confirmation', () => {
  const clips: Int16Array[] = []
  const finished: Int16Array[] = []
  const gate = new VoiceGate(
    (value) => { if (value instanceof Int16Array) finished.push(value) },
    (clip) => clips.push(clip),
    () => {}
  )
  const feed = (level: number, n: number) => {
    for (let i = 0; i < n; i++) gate.process(new Float32Array(128).fill(level))
  }
  feed(.12, 50)
  feed(0, 14)
  feed(.11, 50)
  feed(0, 13)
  feed(.15, 90)
  feed(0, 9)
  expect(clips).toHaveLength(2)
  feed(0, 1)
  expect(clips).toHaveLength(3)
  feed(0, 44)
  expect(finished).toHaveLength(0)
  feed(0, 1)
  expect(finished).toEqual([clips[2]])
})

test('only an exact completed snapshot can shorten silence and longer pauses still win after resuming', () => {
  for (const resume of [false, true]) {
    const clips: Int16Array[] = []
    const sent: Int16Array[] = []
    const gate = new VoiceGate((x) => { if (x instanceof Int16Array) sent.push(x) },
      (x) => clips.push(x), () => {})
    const feed = (level: number, n: number) => {
      for (let i = 0; i < n; i++) gate.process(new Float32Array(128).fill(level))
    }
    feed(.14, 150)
    feed(0, 14)
    gate.completed(clips[0].length)
    feed(0, 31)
    expect(sent).toEqual([])
    if (resume) {
      feed(.2, 40)
      feed(0, 25)
      gate.completed(clips[0].length)
      feed(0, 29)
      expect(sent).toEqual([])
    }
    feed(0, 1)
    expect(sent).toEqual([clips[resume ? 1 : 0]])
  }
})

test('a question after a long pause gets the full final consonant and a continuous 320 ms', () => {
  const sent: Int16Array[] = []
  const clips: Int16Array[] = []
  const gate = new VoiceGate(
    (value) => {
      if (value instanceof Int16Array) sent.push(value)
    },
    (clip) => clips.push(clip),
    () => {}
  )
  const feed = (level: number, n: number) => {
    for (let i = 0; i < n; i++) gate.process(new Float32Array(128).fill(level))
  }
  feed(0.12, 130)
  feed(0, 15)
  gate.completed(clips[0].length)
  feed(0, 28) // 344 ms after a statement. Keep listening.
  feed(0.12, 100)
  feed(0, 9)
  expect(clips).toHaveLength(1)
  feed(0, 1)
  expect(clips).toHaveLength(2)
  gate.completed(clips[1].length, true)
  feed(0, 29)
  expect(sent).toEqual([])
  feed(0, 1)
  expect(sent).toEqual([clips[1]])
})

test('idle microphone pre-roll cannot make a short utterance eligible for early submission', () => {
  for (const idle of [0, 200]) {
    let preview = 0
    const sent: Int16Array[] = []
    const gate = new VoiceGate(
      (x) => { if (x instanceof Int16Array) sent.push(x) },
      (x) => { preview = x.length },
      () => {}
    )
    const feed = (value: number, n: number) => {
      for (let i = 0; i < n; i++) gate.process(new Float32Array(128).fill(value))
    }
    feed(0, idle)
    feed(0.14, 60)
    feed(0, 12)
    expect(preview).toBeGreaterThan(0)
    gate.completed(preview, true)
    feed(0, 42)
    expect(sent).toHaveLength(0)
    feed(0, 1)
    expect(sent).toHaveLength(1)
  }
})
