import { describe, expect, it } from 'vitest'
import { ScheduledSpeechSource, selectSpeechSource } from '../face/speechSource'
import { presentedTime, SpeechClock } from './speechClock'

const loud = { energy: 0.9, lowBand: 0.1, midBand: 0.3, highBand: 0.4, isSpeaking: true }
const quiet = { ...loud, energy: 0, isSpeaking: false }
const graph = (contextTime = 9.96, performanceTime = 990) => ({
  state: 'running' as AudioContextState,
  currentTime: 10,
  outputLatency: 0.02,
  getOutputTimestamp: () => ({ contextTime, performanceTime })
})

describe('device presentation time', () => {
  it('advances the last device stamp to this frame without subtracting latency twice', () => {
    expect(presentedTime(graph(), 1000)).toBeCloseTo(9.97)
  })

  it.each([
    ['zero stub', 0, 0],
    ['stale device', 9.6, 650],
    ['future clock', 9.96, 1040],
    ['ahead of scheduled audio', 10.01, 999],
    ['different time origin', 2, 997],
    ['invalid sample', NaN, 995]
  ] as const)('estimates playout from outputLatency on a %s', (_, sample, timestamp) => {
    expect(presentedTime(graph(sample, timestamp), 1000)).toBeCloseTo(9.98)
  })

  it('tolerates missing or throwing APIs, never returning a negative context time', () => {
    const stub = { currentTime: 0.01, state: 'running' as const }
    expect(presentedTime(stub, 50)).toBe(0.01)
    expect(presentedTime({ ...stub, outputLatency: NaN }, 50)).toBe(0.01)
    const unsupported = () => { throw new Error('not implemented') }
    expect(presentedTime({ ...stub, outputLatency: 0.05, getOutputTimestamp: unsupported }, 50)).toBe(0)
  })
})

describe('mouth playback', () => {
  it('waits for the first audible sample, then exposes the consonant on the first frame', () => {
    const audioContext = graph(9.96, 1000)
    const info = { audioContext, startTime: 10 }
    const clock = new SpeechClock()
    const source = new ScheduledSpeechSource()
    const loaded = source.update({
      words: [], wtimes: [], wdurations: [], revision: 1,
      visemes: ['PP', 'aa', 'sil'], vtimes: [0, 65, 160], vdurations: [65, 95, 100]
    })
    function frame(ms: number) {
      audioContext.currentTime = 10 + ms / 1000
      const { elapsed, audio } = clock.sample(info, loud, 1000 + ms)
      return selectSpeechSource({
        scheduled: { source, playbackSeconds: elapsed, loaded },
        acoustic: null,
        isSpeaking: Boolean(audio?.isSpeaking)
      })
    }
    expect(frame(0).claimsMouth).toBe(false)
    expect(frame(33).claimsMouth).toBe(false)
    expect(frame(50).contributions['viseme:PP']).toBeGreaterThan(0)
    expect(frame(145).contributions['viseme:aa']).toBeGreaterThan(0)
    expect(frame(225).claimsMouth).toBe(false)
  })

  it('keeps energy aligned with the vowel even when the graph already renders silence', () => {
    const clock = new SpeechClock()
    const audioContext = graph(9.96, 1000)
    const info = { audioContext, startTime: 10 }
    expect(clock.sample(info, loud, 1000).audio).toBeNull()
    audioContext.currentTime += 0.04
    expect(clock.sample(info, quiet, 1040).audio).toBe(loud)
    audioContext.currentTime += 0.04
    expect(clock.sample(info, quiet, 1080).audio).toBe(quiet)
  })

  it('holds position on timestamp jitter, then resets on an interruption, seek or context switch', () => {
    const clock = new SpeechClock()
    const audioContext = graph()
    const info = { audioContext, startTime: 9.5 }
    expect(clock.sample(info, loud, 1000).elapsed).toBeCloseTo(0.47)
    audioContext.getOutputTimestamp = () => ({ contextTime: 9.94, performanceTime: 1010 })
    expect(clock.sample(info, loud, 1010).elapsed).toBeCloseTo(0.47)
    expect(clock.sample(undefined, quiet, 1010)).toEqual({ elapsed: Infinity, audio: quiet })
    expect(clock.sample(info, quiet, 1010).elapsed).toBeCloseTo(0.44)
    expect(clock.sample({ ...info, startTime: 9.8 }, quiet, 1010).elapsed).toBeCloseTo(0.14)
    expect(clock.sample({ audioContext: graph(9.88, 1010), startTime: 9.8 }, quiet, 1010).elapsed).toBeCloseTo(0.08)
    expect(clock.sample({ ...info, startTime: 0 }, null)).toEqual({ elapsed: Infinity, audio: null })
  })

  it('does not open the mouth while suspended or delay browser speech without an audio graph', () => {
    const clock = new SpeechClock()
    const audioContext = graph()
    const info = { audioContext, startTime: 9 }
    audioContext.state = 'suspended'
    expect(clock.sample(info, loud, 1000)).toEqual({ elapsed: -Infinity, audio: null })
    audioContext.state = 'running'
    expect(clock.sample(info, quiet, 1000).audio).toBe(quiet)
    expect(clock.sample({ audioContext: null, startTime: 1 }, null, 1150).elapsed).toBeCloseTo(0.15)
  })

  it('does not delay a graph with no device latency information or a direct live talk analyser', () => {
    const clock = new SpeechClock()
    const instant = { currentTime: 1, state: 'running' as const }
    expect(clock.sample({ audioContext: instant, startTime: 1 }, loud)).toEqual({ elapsed: 0, audio: loud })
    expect(clock.sample(undefined, loud)).toEqual({ elapsed: Infinity, audio: loud })
  })
})
