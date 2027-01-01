import { describe, expect, it } from 'vitest'
import { enough, pictureFor } from './hosted'

const pictures = (...indexes: number[]) => new Map(indexes.map((index) => [index, true]))

describe('when a hosted line may start', () => {
  // Timings from our own runs of a 71 picture line.
  it('starts a fast worker after its first block', () => {
    expect(enough(28, 71, 1037)).toBe(true)
    expect(enough(16, 71, 556)).toBe(true)
  })
  it('makes a slow worker build up a lead', () => {
    expect(enough(12, 71, 1700)).toBe(false)
    expect(enough(40, 71, 3200)).toBe(true)
  })
  it('waits for more than a stray picture, unless that is the whole line', () => {
    expect(enough(3, 71, 20)).toBe(false)
    expect(enough(3, 3, 900)).toBe(true)
  })
})

describe('which picture to show', () => {
  it('follows the voice', () => {
    expect(pictureFor(pictures(0, 1, 2), 0)).toBe(0)
    expect(pictureFor(pictures(0, 1, 2), 79)).toBe(1)
  })
  it('holds the last one briefly, then gives way to the head in the page', () => {
    expect(pictureFor(pictures(0, 1), 120)).toBe(1)
    expect(pictureFor(pictures(0, 1), 130)).toBeUndefined()
  })
  it('never shows a mouth before its sound', () => {
    expect(pictureFor(pictures(5), 100)).toBeUndefined()
  })
})
