import { describe, expect, it } from 'vitest'

import { SpeechPhrasing } from './speechPhrasing'

describe('speech phrasing', () => {
  it.each([24, 30, 60, 72, 90, 120])('keeps word gaps and marks a sustained pause once at %i Hz', (hz) => {
    const rhythm = new SpeechPhrasing()
    const play = (seconds: number, voiced: boolean) =>
      Array.from({ length: Math.round(seconds * hz) }, () => rhythm.update(1 / hz, voiced, true))
    expect(rhythm.speaking).toBe(false)
    for (let i = 0; i < 4; i++) {
      play(0.25, true)
      expect(play(0.15, false).every((x) => x === 0)).toBe(true)
      expect(rhythm.speaking).toBe(true)
    }
    play(0.25, true)
    const pause = play(4, false)
    expect(rhythm.speaking).toBe(false)
    const peak = Math.max(...pause)
    expect(peak).toBeCloseTo((2 * Math.PI) / 180, 3)
    expect((pause.indexOf(peak) + 1) / hz).toBeCloseTo(0.495, 1)
    expect(pause.slice(hz).every((x) => x === 0)).toBe(true)
  })

  it('ignores brief sounds, closely spaced beats, stale frames and revoked turns', () => {
    const rhythm = new SpeechPhrasing()
    const play = (frames: number, voiced: boolean) =>
      Math.max(...Array.from({ length: frames }, () => rhythm.update(1 / 60, voiced, true)))
    play(10, true)
    expect(play(60, false)).toBe(0)
    play(60, true)
    expect(play(42, false)).toBeGreaterThan(0.03)
    play(48, true)
    expect(play(60, false)).toBe(0)
    play(60, true)
    expect(rhythm.update(5, false, true)).toBe(0)
    expect(play(60, false)).toBe(0)
    play(60, true)
    rhythm.reset()
    expect(play(60, false)).toBe(0)
  })
})
