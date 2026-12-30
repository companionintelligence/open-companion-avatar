import { describe, expect, it } from 'vitest'

import { ScheduledSpeechSource } from '../face/speechSource'
import { DeviceTimeline } from './deviceTimeline'
import { openProgressiveStream } from './timedStream'

describe('live word corrections', () => {
  it.each([1, 1000])('replaces estimates with measured word positions in %i units/s', unit => {
    const voice = new DeviceTimeline('one two three', 1)
    expect(voice.boundary(0, 0.5 * unit, 0)).toBe(true)
    expect(voice.boundary(8, 1 * unit, 590)).toBe(true)
    expect(voice.boundary(4, 1 * unit, 600)).toBe(false)
    expect(voice.boundary(8, 1 * unit, 700)).toBe(false)
    expect(voice.snapshot()).toMatchObject({
      words: ['one', 'two', 'three'], wtimes: [0, 250, 500], observedStarts: 2
    })
    expect(voice.snapshot()).toEqual(voice.snapshot())
  })

  it('uses UTF-16 positions for repeated words and ignores malformed or stale boundaries', () => {
    const voice = new DeviceTimeline('😀 hello hello!', 1)
    expect(voice.boundary(-1, 0, 0)).toBe(false)
    expect(voice.boundary(99, 1, 1)).toBe(false)
    expect(voice.boundary(3, NaN, 123)).toBe(true)
    expect(voice.boundary(9, NaN, 333)).toBe(true)
    expect(voice.snapshot().wtimes).toEqual([0, 123, 333])
    expect(voice.snapshot().duration).toBeGreaterThan(0.333)
  })

  it('makes real visemes before a callback and retimes them in place when the device reports new starts', () => {
    const voice = new DeviceTimeline('baby mama', 1)
    const mouth = new ScheduledSpeechSource()
    expect(mouth.update({ ...voice.snapshot(), revision: 1 })).toBe(true)
    const initial = mouth.weightsAt(0.35)
    expect(Object.keys(initial).length).toBeGreaterThan(0)
    voice.boundary(0, 0, 0)
    voice.boundary(5, 0.48, 495)
    expect(mouth.update({ ...voice.snapshot(), revision: 2 })).toBe(true)
    expect(mouth.weightsAt(0.35)).not.toEqual(initial)
    expect(mouth.update(null)).toBe(false)
    expect(mouth.weightsAt(0.35)).toEqual({})
  })
})

describe('raw speech stream limits', () => {
  it.each(['', 'rate=0', 'rate=90000', 'rate=24000;channels=2'])('refuses %s', parameter => {
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({ cancel() { cancelled = true } })
    expect(() => openProgressiveStream(body, 'audio/vnd.ci.stream-pcm;' + parameter,
      new AbortController().signal)).toThrow(/rate/)
    expect(cancelled).toBe(true)
  })
})
