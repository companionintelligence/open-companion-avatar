import { test, expect } from 'vitest'
import { PictureTurn, actorName, MAX_WAIT, pictureBudget } from './turn'
import { opening, pictureAt } from './clock'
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
  expect(pictureAt(0, 0, [], [], -1)).toBe(-1)
  expect(pictureAt(160, 6, [], [], 5)).toBe(5)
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
  for (const hz of [50, 60, 72, 90, 120]) {
    const gaps = Array.from({ length: 100 }, (_, j) => Math.abs(Math.sin(j)))
    const displayed: number[] = []
    let last = -1
    for (let t = 0; t < 4000; t += 1000 / hz) {
      const n = pictureAt(t, gaps.length, gaps, c, last)
      if (n !== last) displayed.push(n)
      last = n
    }
    expect(displayed).toEqual(gaps.map((_, i) => i))
  }
})
test('a delayed paint recovers in order, while resuming a hidden tab seeks to the live frame', () => {
  expect(pictureAt(126, 50, [], [], 1)).toBe(2)
  expect(pictureAt(142, 50, [], [], 2)).toBe(3)
  expect(pictureAt(900, 50, [], [], 3)).toBe(22)
  expect(pictureAt(901, 23, [], [], 22)).toBe(22)
})
test('a mouth opening changes the boundary without dropping an image', () => {
  const c = [
    {
      offset: 0,
      duration: 1,
      timings: { visemes: ['aa'], vtimes: [0], vdurations: [900], words: [], wtimes: [], wdurations: [] },
    },
  ]
  expect(pictureAt(36, 2, [0, 1], c, 0)).toBe(1)
  expect(pictureAt(36, 1, [0, 1], c, 0)).toBe(0)
  expect(pictureAt(42, 2, [1, 0], c, 0)).toBe(0)
  expect(pictureAt(50, 2, [1, 0], c, 0)).toBe(1)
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

test('one orphaned frame cannot flash a frozen face before the next block arrives', () => {
  const video = new PictureTurn(true)
  expect(video.choose(1, 500)).toBe('video')
  expect(video.tick(0, 1)).toBe(false)
  expect(video.tick(1, 1)).toBe(false)
  expect(video.tick(1, 2)).toBe(true)
  expect(video.tick(1, 6)).toBe(true)
})

test('recovered video needs both time on the local rig and a contiguous runway', () => {
  const video = new PictureTurn(true)
  video.choose(8, 210)
  expect(video.tick(7, 8)).toBe(true)
  expect(video.tick(10, 8)).toBe(false)
  expect(video.tick(11, 24)).toBe(false)
  expect(video.tick(16, 27)).toBe(false)
  expect(video.tick(17, 29)).toBe(true)
  expect(video.tick(31, 29)).toBe(false)
  expect(video.tick(38, 39, true)).toBe(false)
  expect(video.tick(39, 47, true)).toBe(true)
})
