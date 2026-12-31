import { describe, expect, it } from 'vitest'
import { juneExpression, type JuneIntent } from './juneExpression'
import { ARKIT_52, regionOf } from './regions'

const cue = { text: 'Welcome to the machine room.', elapsed: 0.7, duration: 3, accent: 0.7 }

describe('June playback-sampled expressions', () => {
  it('leads a stress with the brow, follows it with the cheeks and eases out', () => {
    const pose = (elapsed: number) => juneExpression({ ...cue, elapsed })
    const early = pose(0.64)
    const late = pose(0.79)
    expect(early.browOuterUpRight).toBeGreaterThan(late.browOuterUpRight)
    expect(late.cheekSquintLeft).toBeGreaterThan(early.cheekSquintLeft)
    expect(early.browOuterUpLeft).toBeLessThan(early.browOuterUpRight)
    expect(late.cheekSquintLeft).toBeGreaterThan(0.45)
    expect(pose(2.99).browInnerUp).toBeLessThan(0.01)
    expect(juneExpression({ ...cue, strength: 0.5 }).browInnerUp).toBeCloseTo(pose(0.7).browInnerUp / 2)
    expect(pose(0.7)).toEqual(juneExpression(cue))
  })

  it('distinguishes questions, concentration and concern from a welcome', () => {
    const ask = (elapsed: number) => juneExpression({ ...cue, elapsed, text: 'Ready to try it?' })
    expect(ask(2.7).eyeWideRight).toBeGreaterThan(ask(1.5).eyeWideRight)
    expect(juneExpression({ ...cue, text: 'Perhaps a smaller one.' }).browDownLeft).toBeGreaterThan(0)
    expect(juneExpression({ ...cue, text: 'I am sorry.' }).cheekSquintLeft).toBeUndefined()
    expect(juneExpression(cue).eyeSquintRight).toBeGreaterThan(0)
  })

  it('releases on invalid timing, silence, cancellation, neutral or reduced motion', () => {
    for (const elapsed of [-1, 0, 3, 100, Infinity, NaN]) expect(juneExpression({ ...cue, elapsed })).toEqual({})
    for (const duration of [0, Infinity, NaN]) expect(juneExpression({ ...cue, duration })).toEqual({})
    expect(juneExpression({ ...cue, text: ' ' })).toEqual({})
    expect(juneExpression({ ...cue, reducedMotion: true })).toEqual({})
    expect(juneExpression({ ...cue, intent: 'neutral' })).toEqual({})
    expect(juneExpression({ ...cue, strength: NaN })).toEqual({})
  })

  it('leaves articulation, blinking and gaze free across a whole utterance', () => {
    const intents: JuneIntent[] = ['welcome', 'consider', 'concern', 'question', 'explain']
    for (const intent of intents) {
      const keys = new Set<string>()
      for (let i = 0; i < 270; i++) {
        const weights = juneExpression({ ...cue, elapsed: i / 90, intent, strength: 1.4 })
        for (const [key, weight] of Object.entries(weights)) {
          keys.add(key)
          if (!(weight >= 0 && weight <= 1)) throw new Error(`${key} out of range`)
        }
      }
      expect(keys.size).toBeGreaterThan(3)
      for (const key of keys) {
        expect(ARKIT_52).toContain(key)
        expect(['brows', 'cheeks', 'eyelids']).toContain(regionOf(key))
        expect(key.startsWith('eyeBlink')).toBe(false)
      }
    }
  })
})
