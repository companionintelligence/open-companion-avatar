import { describe, expect, it } from 'vitest'
import { portraitFrames, focusScore, type Frame } from './portraitFrames'

const at = (angle: number, time: number, changes: Partial<Frame> = {}): Frame => ({
  angle,
  time,
  error: 2,
  expression: 0.05,
  focus: 0.7,
  ...changes,
})
describe('identity from video', () => {
  it('prioritizes neutral sharp frames and distinct views over time spent in a pose', () => {
    const turns = [
      at(0, 0, { expression: 0.91 }),
      at(0, 0.3, { focus: 0.09 }),
      at(1, 0.5),
      at(35, 0.9),
      at(-32, 2),
      at(-17, 2.3),
      at(20, 2.5),
      at(58, 2.6, { error: 15 }),
      at(59, 2.7, { expression: 1 }),
      at(31, 2.8, { focus: 0 }),
      ...Array.from({ length: 20 }, (_, i) => at(2 + (i % 2), 3 + i * 0.1, { expression: 0.22 })),
    ]
    const chosen = portraitFrames(turns)
    expect(chosen.map((f) => f.time)).toEqual([0.5, 0.9, 2, 2.3, 2.5])
    expect(portraitFrames(turns.slice().reverse())).toEqual(chosen)
  })
  it('requires a usable frontal sample and reports a single direction honestly', () => {
    expect(() => portraitFrames([])).toThrow(/face/i)
    expect(() => portraitFrames([at(42, 0), at(-33, 0.5)])).toThrow(/front/i)
    expect(() => portraitFrames([at(0, 0, { focus: NaN })])).toThrow()
    expect(portraitFrames([at(5, 0), at(7, 1), at(1, 2)])).toEqual([at(1, 2)])
  })
  it('keeps the frontal view even if there are many strong side views', () => {
    const views = Array.from({ length: 25 }, (_, i) => at((i - 12) * 5, i * 0.2))
    const chosen = portraitFrames(views)
    expect(chosen).toHaveLength(6)
    expect(chosen.some((f) => f.angle === 0)).toBe(true)
    expect(chosen.some((f) => f.angle <= -30)).toBe(true)
    expect(chosen.some((f) => f.angle >= 30)).toBe(true)
  })
  it('scores a sharp edge higher than a defocused one in the same light', () => {
    function image(falloff: number, offset = 0) {
      const data = new Uint8ClampedArray(64 * 64 * 4)
      for (let i = 0; i < 64 * 64; i++) {
        const v = Math.max(0, Math.min(100, 50 + ((i % 64) - 32) * falloff)) + offset
        data.set([v, v, v, 255], i * 4)
      }
      return focusScore({ data, width: 64, height: 64 })
    }
    expect(image(100)).toBeGreaterThan(image(5) * 2)
    expect(image(100)).toBeCloseTo(image(100, 80))
  })
})
