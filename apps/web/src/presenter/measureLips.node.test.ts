import { describe, expect, it } from 'vitest'
import { VisemeSchedule } from '@ci-avatar/engine'
import { measureLips } from './measureLips'

// Segment times in milliseconds. All waveforms are deterministic and mono.
function clip(...segments: [number, number, number?][]) {
  const samples = new Float32Array(segments.reduce((total, [ms]) => total + ms * 24, 0))
  let i = 0
  for (const [ms, amplitude, hz = 200] of segments) {
    for (let j = 0; j < ms * 24; j++) samples[i++] = amplitude * Math.sin((Math.PI * 2 * j * hz) / 24000)
  }
  return { sampleRate: 24000, duration: samples.length / 24000, getChannelData: () => samples }
}

describe('host portrait speech', () => {
  it('uses the exact synthesizer clock even when the spelling suggests other sounds', () => {
    const cues = {
      words: [],
      wtimes: [],
      wdurations: [],
      visemes: ['U', 'PP', 'O'],
      vtimes: [0, 102, 158],
      vdurations: [102, 56, 172],
    }
    const { timings, sample } = measureLips('a', clip([150, 0.03], [180, 0.4]), cues)
    expect(timings).toMatchObject(cues)
    const opening = sample(0.08)
    expect(sample(0.24).energy).toBeGreaterThan(opening.energy)
    // A seek backwards does not depend on the previous sample or RAF cadence.
    expect(sample(0.08)).toEqual(opening)
    expect(sample(-1).isSpeaking).toBe(false)
    expect(sample(0.33).isSpeaking).toBe(false)
  })

  it('excludes leading, internal and trailing quiet spans from inferred mouth movement', () => {
    const pcm = clip([100, 0], [140, 0.4], [230, 0], [130, 0.35], [95, 0])
    const { timings: t, sample } = measureLips('Oh, oh!', pcm)
    for (const ms of [20, 330, 650]) {
      expect(sample(ms / 1000).isSpeaking).toBe(false)
      expect(
        t.visemes.some((v, i) => v === 'sil' && t.vtimes[i] <= ms && t.vtimes[i] + t.vdurations[i] > ms)
      ).toBe(true)
    }
    expect(t.vdurations.reduce((a, b) => a + b, 0)).toBeCloseTo(695)
    expect(sample(0.2).isSpeaking).toBe(true)
    expect(sample(0.52).isSpeaking).toBe(true)
  })

  it('moves a bilabial closure with a measured dip and keeps its neighboring vowels open', () => {
    function lips(at: number) {
      const { timings: t } = measureLips('aba', clip([at, 0.3], [60, 0.002], [340 - at, 0.3]))
      const schedule = new VisemeSchedule()
      schedule.setFromArrays(t.visemes, t.vtimes, t.vdurations)
      return (ms: number) => schedule.weightsAt(ms / 1000)['viseme:PP'] ?? 0
    }
    const early = lips(100)
    const late = lips(235)
    expect(early(130)).toBe(1)
    expect(early(265)).toBe(0)
    expect(late(265)).toBe(1)
    expect(late(130)).toBe(0)
  })

  it('distinguishes hiss, formants and voiced low energy from the waveform', () => {
    const { sample } = measureLips('see', clip([90, 0.14, 5500], [100, 0.14, 1300], [90, 0.14]))
    expect(sample(0.06).highBand).toBeGreaterThan(sample(0.06).lowBand)
    expect(sample(0.14).midBand).toBeGreaterThan(sample(0.14).lowBand)
    expect(sample(0.22).lowBand).toBeGreaterThan(sample(0.22).highBand)
  })

  it('avoids pitch-cycle jaw chatter while preserving the timing of a stop and a new stress', () => {
    const { sample } = measureLips('aba', clip([240, 0.12, 80], [40, 0], [200, 0.32, 80]))
    const sustained = Array.from({ length: 20 }, (_, i) => sample((15 + i * 10) / 1000).energy)
    expect(Math.max(...sustained) - Math.min(...sustained)).toBeLessThan(0.006)
    expect(sample(0.235).energy).toBeGreaterThan(0.22)
    for (const t of [0.245, 0.255, 0.265, 0.275]) expect(sample(t).energy).toBe(0)
    expect(sample(0.285).energy).toBeGreaterThan(0.4)
  })

  it('keeps a silent clip closed, and falls back safely for incomplete alignment', () => {
    const silent = measureLips('hello', clip([200, 0]), {
      words: [],
      wtimes: [],
      wdurations: [],
      visemes: ['aa'],
      vtimes: [0],
      vdurations: [200],
    })
    expect(silent.timings.visemes).toEqual(['sil'])
    expect(silent.sample(0.19).energy).toBe(0)
    const broken = { words: [], wtimes: [], wdurations: [], visemes: ['aa'], vtimes: [], vdurations: [10] }
    const { timings } = measureLips('pay', clip([240, 0.2]), broken)
    expect(timings.visemes).toContain('PP')
    expect(timings.vdurations.every((ms) => ms > 0)).toBe(true)
  })
})
