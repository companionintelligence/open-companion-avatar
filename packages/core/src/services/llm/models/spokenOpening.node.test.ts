import { describe, expect, it } from 'vitest'

import { spokenOpening } from './spokenOpening'

describe('spoken response boundaries', () => {
  it('dispatches the next two complete words after a one-word exclamation', () => {
    const split = spokenOpening()
    expect(split('Ha!', false)).toEqual(['Ha!'])
    expect(split(" I'm afrai", false)).toEqual([])
    expect(split('d ', false)).toEqual([" I'm afraid"])
    expect(split('Bay 07 is strictly indoors.', true)).toEqual([' Bay 07 is strictly indoors.'])
  })

  it('keeps the complete greeting and bay number together at every stream split', () => {
    const reply = "Hello there! Welcome to Bay 07. I'm June."
    for (let i = 0; i <= reply.length; i++) {
      const split = spokenOpening()
      const parts = [...split(reply.slice(0, i), false), ...split(reply.slice(i), false), ...split('', true)]
      expect(parts).toEqual(['Hello there!', ' Welcome to Bay 07.', " I'm June."])
    }
  })

  it('waits for the bay identifier without guessing whether it is numeric', () => {
    const split = spokenOpening()
    expect(split('Welcome to Bay ', false)).toEqual([])
    expect(split('0', false)).toEqual([])
    expect(split('7 ', false)).toEqual(['Welcome to Bay 07'])
    expect(split('again', true)).toEqual([' again'])
    const street = spokenOpening()
    expect(street('Turn onto Bay Street now', true)).toEqual(['Turn onto Bay', ' Street now'])
  })

  it('preserves every character when punctuation or a number lands in a separate chunk', () => {
    for (const reply of ['Welcome to Bay', 'Welcome to Bay 07', 'Here! The fee is $4.75.', 'Hi! Now enter Bay 07.']) {
      const split = spokenOpening()
      expect([...Array.from(reply).flatMap(c => split(c, false)), ...split('', true)].join('')).toBe(reply)
    }
  })
})
