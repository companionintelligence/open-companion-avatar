import { describe, expect, it } from 'vitest'
import { phraseExpression } from './phraseExpression'

const sample = (at: number) => {
  const energy = at >= 0.2 && at < 1.5 ? (at >= 0.71 && at < 0.78 ? 0.45 : 0.13) : 0
  return { energy, lowBand: 0.8, highBand: 0, midBand: 0.2, isSpeaking: energy > 0 }
}

describe('host speech expression', () => {
  it('accents a voiced peak and recovers without carrying frame state across seeks', () => {
    const line = phraseExpression('Tomorrow.', 2, sample)
    const peak = line(0.78)!
    expect(peak.pitch).toBeGreaterThan(0.03)
    expect(line(1.02)!.pitch).toBeLessThan(0)
    expect(line(0.78)).toEqual(peak)
    const hiss = phraseExpression('Tomorrow.', 2, (t) => ({ ...sample(t), highBand: 0.92 }))
    expect(hiss(0.78)!.pitch).toBe(0)
    expect(line(0.18)).toBeUndefined()
    expect(line(1.9)).toBeUndefined()
    expect(phraseExpression('Hi!', 2, () => sample(0))(1)).toBeUndefined()
  })

  it('lifts a question on the final voiced sound, before trailing padding', () => {
    const question = phraseExpression('Tomorrow?', 2, sample)
    expect(question(0.78)!.roll).toBe(0)
    expect(question(1.39)!.pitch).toBeLessThan(-0.035)
    expect(question(1.39)!.roll).toBeGreaterThan(0.035)
    expect(question(1.74)!.roll).toBeLessThan(0.005)
    expect(phraseExpression('Tomorrow.', 2, sample)(1.39)!.roll).toBe(0)
  })

  it('softens calm delivery and avoids a greeting smile over condolences', () => {
    const bright = phraseExpression('Hello!', 2, sample, 'bright')(0.78)!
    const calm = phraseExpression('Hello!', 2, sample, 'calm')(0.78)!
    expect(bright.pitch).toBeGreaterThan(calm.pitch)
    expect(bright.smile).toBeGreaterThan(calm.smile)
    expect(phraseExpression('Hello, I am sorry.', 2, sample, 'bright')(0.78)!.smile).toBe(0)
  })
})
