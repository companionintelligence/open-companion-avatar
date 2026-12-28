import { describe, expect, it } from 'vitest'
import { command, liveMouth } from './cues'

describe('Voice in June Comes Home', () => {
  it('holds lip closure at the real beginning of each clause and skips silence', () => {
    expect(
      liveMouth({
        visemes: ['PP', 'aa', 'sil', 'FF', 'U'],
        vtimes: [0, 75, 150, 270, 350],
        vdurations: [75, 75, 120, 80, 115]
      })
    ).toEqual([
      [0, 'p', 0.075],
      [0.075, 'a', 0.075],
      [0.27, 'f', 0.08],
      [0.35, 'u', 0.115]
    ])
  })
  it('ignores invalid or unaligned cues instead of injecting guessed mouth movement', () => {
    expect(liveMouth({ visemes: ['PP'], vtimes: [0], vdurations: [] })).toEqual([])
    expect(
      liveMouth({ visemes: ['O', 'kk', '__proto__', 'E'], vtimes: [0, NaN, 7, -3], vdurations: [0, 5, 2, 5] })
    ).toEqual([])
  })
  it('scopes the transport commands to the visible tape drives', () => {
    for (const i of [0, 1, 3]) expect(command('Stop the tape drive!', i)).toBeUndefined()
    expect(command('Please, pause the tape drive.', 2)).toBe('pause')
    expect(command('start the tape drive', 2)).toBe('start')
    expect(command('Show me Bay 07.', 0)).toBe('archive')
    expect(command('Walk around the coffee table.', 2)).toBe('walk')
  })
  it('requires explicit full commands, including after a chapter change', () => {
    for (const value of [
      'can I stop the tape drive?',
      'do not stop the tape drive',
      'start the tape drive and save the result',
      'I said “show me the tape drives”',
      'pause the tape drive now',
      'start the tape drive; run',
      'stop'
    ])
      expect(command(value, 2)).toBeUndefined()
  })
})
