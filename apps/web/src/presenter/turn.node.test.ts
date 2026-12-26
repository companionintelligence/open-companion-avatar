import { test, expect } from 'vitest'
import { PictureTurn, actorName, MAX_WAIT, pictureBudget } from './turn'
import { opening, pick } from './clock'
test('no GPU on the first turn, warm GPU on the next', () => {
  const a = new PictureTurn(false)
  expect(a.choose(0, 0)).toBe('gaussian')
  expect(a.choose(12, 25)).toBe('gaussian')
  const b = new PictureTurn(true)
  expect(b.choose(0, 30)).toBe('pending')
  expect(b.choose(3, 300)).toBe('video')
  expect(b.tick(2, 3)).toBe(true)
})
test('late opening and mid-sentence starvation recover without changing the voice clock', () => {
  const a = new PictureTurn(true)
  expect(a.choose(2, MAX_WAIT)).toBe('joining')
  expect(a.choose(100, MAX_WAIT + 200)).toBe('joining')
  const b = new PictureTurn(true)
  b.choose(8, 225)
  expect(b.tick(8, 8)).toBe(true)
  expect(b.tick(10, 8)).toBe(false)
  expect(b.tick(11, 60)).toBe(false)
})
test('invalid names, missing landmarks and absent frames', () => {
  expect(actorName('../john')).toBe('john')
  expect(actorName('jane')).toBe('jane')
  expect(opening(-1, 'john')).toBeNaN()
  expect(pick(0, 0, [], [], -1, -1, false)).toBe(-1)
  expect(pick(4, 6, [], [], 5, 3, false)).toBe(5)
})
test('bounded lip retiming neither reverses nor seeks beyond available frames', () => {
  const c = [
    {
      offset: 0,
      duration: 4,
      timings: {
        visemes: ['aa', 'PP', 'U'],
        vtimes: [0, 500, 700],
        vdurations: [500, 200, 200],
        words: [],
        wtimes: [],
        wdurations: [],
      },
    },
  ]
  let last = -1,
    held = false
  for (let i = 0; i < 60; i++) {
    const n = pick(
      i,
      i + 4,
      Array.from({ length: 64 }, (_, j) => Math.abs(Math.sin(j))),
      c,
      last,
      i - 1,
      held,
    )
    expect(n >= last && n < i + 4 && Math.abs(n - i) <= 2).toBe(true)
    held = n === last
    last = n
  }
})

test('speech starts on deadline, late video can join only with sufficient lead', () => {
  const a = new PictureTurn(true)
  // A slow transcription and first phrase together cost 1.538s.
  const budget = pictureBudget(1538)
  expect(budget).toBe(77)
  expect(a.choose(0, 76, budget)).toBe('pending')
  expect(a.choose(0, 77, budget)).toBe('joining')
  expect(a.tick(16, 15)).toBe(false)
  expect(a.tick(24, 35)).toBe(false)
  expect(a.tick(32, 44)).toBe(true)
  expect(a.tick(46, 44)).toBe(false)
  expect(a.tick(47, 70)).toBe(false)
  expect(pictureBudget(2100)).toBe(0)
  expect(pictureBudget(700)).toBe(MAX_WAIT)
})
test('a complete short clip can join without a 12-frame reserve', () => {
  const a = new PictureTurn(true)
  expect(a.choose(0, 0, 0)).toBe('joining')
  expect(a.tick(5, 5, true)).toBe(false)
  expect(a.tick(6, 7, true)).toBe(true)
})
