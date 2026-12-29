import { describe, expect, it } from 'vitest'

import { SpeechPhrasing } from './speechPhrasing'

describe('speech phrasing', () => {
  it.each([24, 30, 60, 72, 90, 120])('keeps the three guides’ opening beats distinct at %i Hz', (hz) => {
    const peak = (guide: 'june' | 'oscar' | 'iris') => {
      const phrase = new SpeechPhrasing()
      const line = Array.from({ length: 2 * hz }, () => phrase.update(1 / hz, true, true, guide))
      expect(line.slice(hz).every((x) => x === 0)).toBe(true)
      const angle = line.reduce((a, b) => (Math.abs(a) > Math.abs(b) ? a : b))
      return { time: (line.indexOf(angle) + 1) / hz, degrees: angle * 180 / Math.PI }
    }
    const june = peak('june')
    const oscar = peak('oscar')
    const iris = peak('iris')
    expect(june.time).toBeLessThan(oscar.time)
    expect(june.degrees).toBeCloseTo(0.86, 1)
    expect(oscar.degrees).toBeCloseTo(1.36, 1)
    expect(iris.degrees).toBeCloseTo(-1.44, 1)
  })

  it('waits for speech, yields the opening accent immediately and does not replay it', () => {
    const phrase = new SpeechPhrasing()
    const tick = (voiced = true, free = true) => phrase.update(1 / 60, voiced, free, 'iris')
    for (let i = 0; i < 4; i++) expect(tick()).toBe(0)
    for (let i = 0; i < 30; i++) expect(tick(false)).toBe(0)
    for (let i = 0; i < 12; i++) tick()
    expect(tick()).toBeLessThan(0)
    expect(tick(true, false)).toBe(0)
    for (let i = 0; i < 30; i++) expect(tick()).toBe(0)
  })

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
