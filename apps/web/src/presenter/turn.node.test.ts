import { test, expect } from 'vitest'
import { PictureTurn, actorName, manualTailMs, videoLead } from './turn'
import { opening, pictureAt } from './clock'
test('no GPU on the first turn, warm GPU on the next', () => {
  const a = new PictureTurn(false)
  expect(a.choose(0)).toBe('gaussian')
  expect(a.choose(12)).toBe('gaussian')
  const b = new PictureTurn(true)
  expect(b.choose(0)).toBe('pending')
  expect(b.choose(3)).toBe('video')
  expect(b.tick(2, 3)).toBe(true)
})
test('late opening and mid-sentence starvation recover without changing the voice clock', () => {
  const a = new PictureTurn(true)
  expect(a.choose(1, true)).toBe('joining')
  expect(a.choose(100)).toBe('joining')
  const b = new PictureTurn(true)
  b.choose(8)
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
  expect(a.choose(0)).toBe('pending')
  expect(a.choose(0, true)).toBe('joining')
  expect(a.tick(16, 15)).toBe(false)
  expect(a.tick(24, 35)).toBe(false)
  expect(a.tick(32, 44)).toBe(true)
  expect(a.tick(46, 44)).toBe(false)
  expect(a.tick(47, 70)).toBe(false)
})
test('a short opening phrase gets a small reserve only when the second block still needs PCM', () => {
  expect(videoLead(34559, true)).toBe(0.15)
  expect(videoLead(34560, true)).toBe(0.045)
  expect(videoLead(24000, false)).toBe(0.045)
})
test('a complete short clip can join without a 12-frame reserve', () => {
  const a = new PictureTurn(true)
  expect(a.choose(0, true)).toBe('joining')
  expect(a.tick(5, 5, true)).toBe(false)
  expect(a.tick(6, 7, true)).toBe(true)
})

test('one orphaned frame cannot flash a frozen face before the next block arrives', () => {
  const video = new PictureTurn(true)
  expect(video.choose(1)).toBe('pending')
  expect(video.tick(0, 1)).toBe(false)
  expect(video.tick(1, 1)).toBe(false)
  expect(video.choose(2)).toBe('pending')
  expect(video.choose(2, true)).toBe('video')
  expect(video.tick(1, 2)).toBe(true)
  expect(video.tick(1, 6)).toBe(true)
})

test('recovered video needs both time on the local rig and a contiguous runway', () => {
  const video = new PictureTurn(true)
  video.choose(8)
  expect(video.tick(7, 8)).toBe(true)
  expect(video.tick(10, 8)).toBe(false)
  expect(video.tick(11, 24)).toBe(false)
  expect(video.tick(16, 27)).toBe(false)
  expect(video.tick(17, 29)).toBe(true)
  expect(video.tick(31, 29)).toBe(false)
  expect(video.tick(38, 39, true)).toBe(false)
  expect(video.tick(39, 47, true)).toBe(true)
})

test('a stream catching up after a long delay can resume from the current block', () => {
  const stream = new PictureTurn(true)
  stream.choose(3)
  expect(stream.tick(18, 16)).toBe(false)
  expect(stream.tick(70, 35)).toBe(false)
  expect(stream.tick(132, 133)).toBe(false)
  expect(stream.tick(140, 145)).toBe(false)
  expect(stream.tick(140, 148)).toBe(true)
  expect(stream.tick(146, 153)).toBe(true)
})

test('a second stall suppresses repeated short joins', () => {
  const stream = new PictureTurn(true)
  stream.choose(3)
  expect(stream.tick(18, 16)).toBe(false)
  expect(stream.tick(40, 48)).toBe(true)
  expect(stream.tick(50, 48)).toBe(false)
  expect(stream.tick(75, 83)).toBe(false)
  expect(stream.tick(79, 91)).toBe(true)
})

test('voice priority keeps a stable local face through a late video tail', () => {
  const a = new PictureTurn(true, true)
  expect(a.choose(0, true)).toBe('joining')
  expect(a.tick(18, 17)).toBe(false)
  expect(a.tick(20, 24, true)).toBe(false)
  const b = new PictureTurn(true, true)
  expect(b.choose(0, true)).toBe('joining')
  expect(b.tick(20, 32)).toBe(true)
  expect(pictureAt(800, 32, [], [], -1)).toBe(20)
  const c = new PictureTurn(true, true)
  expect(c.choose(3, true)).toBe('video')
})

test('voice priority does not flash the second block just before a gap without weakening recovery', () => {
  const stream = new PictureTurn(true, true)
  stream.choose(0, true)
  expect(stream.tick(10, 16)).toBe(false)
  expect(stream.tick(26, 32)).toBe(false)
  expect(stream.tick(34, 32)).toBe(false)
  expect(stream.tick(38, 48)).toBe(true)
  expect(stream.tick(50, 48)).toBe(false)
  expect(stream.tick(57, 67)).toBe(false)
  expect(stream.tick(66, 74)).toBe(true)
})

test('balanced Halo joins 16-frame bursts without waiting for a nearly full block', () => {
  const stream = new PictureTurn(true, false, true)
  expect(stream.choose(0, true)).toBe('joining')
  expect(stream.tick(8, 16)).toBe(false)
  expect(stream.tick(23, 30)).toBe(false)
  expect(stream.tick(24, 32)).toBe(true)
  expect(stream.tick(34, 32)).toBe(false)
  expect(stream.tick(40, 48)).toBe(false)
  expect(stream.tick(45, 53)).toBe(false)
  expect(stream.tick(46, 54)).toBe(true)
})

test('a late Halo handoff skips a brief flash at the end of speech', () => {
  const stream = new PictureTurn(true, false, true)
  stream.choose(0, true)
  expect(stream.tick(109, 113, true)).toBe(false)
  const fast = new PictureTurn(true, false, true)
  fast.choose(0, true)
  expect(fast.tick(6, 16)).toBe(true)
})

test('only a balanced Halo pair can recover the very first audio interval', () => {
  for (const [priority, short, allowed] of [
    [false, true, true],
    [true, true, false],
    [false, false, false],
  ] as const) {
    const stream = new PictureTurn(true, priority, short)
    expect(stream.choose(0, true)).toBe('joining')
    expect(stream.tick(0, 1)).toBe(false)
    expect(stream.tick(0, 2)).toBe(allowed)
  }
  const late = new PictureTurn(true, false, true)
  late.choose(0, true)
  expect(late.tick(1, 2)).toBe(false)
})

test('balanced playback covers a sustained stall and rejoins a steadily gaining stream', () => {
  const stream = new PictureTurn(true, false, true)
  stream.choose(16)
  expect(stream.tick(16, 16)).toBe(true)
  expect(stream.tick(18, 16)).toBe(false)
  expect(stream.tick(29, 32)).toBe(false)
  expect(stream.tick(44, 48)).toBe(false)
  expect(stream.tick(56, 63)).toBe(false)
  expect(stream.tick(58, 64)).toBe(true)
  // Repeated starvation still requires the larger reserve.
  expect(stream.tick(66, 64)).toBe(false)
  for (const [target, count] of [
    [77, 80],
    [92, 96],
    [106, 112],
  ]) {
    expect(stream.tick(target, count)).toBe(false)
  }
  expect(stream.tick(116, 128)).toBe(true)
})

test('uneven Halo bursts cannot use the reduced handoff reserve', () => {
  const stream = new PictureTurn(true, false, true)
  stream.choose(0, true)
  expect(stream.tick(11, 16)).toBe(false)
  expect(stream.tick(28, 32)).toBe(false)
  expect(stream.tick(42, 48)).toBe(false)
  expect(stream.tick(56, 64)).toBe(true)
})

test('a delayed manual send spends the excess silence on video buffering only', () => {
  const input = new Int16Array(16000)
  expect(manualTailMs(input)).toBe(0)
  input.fill(3000, 0, 16000 - 390 * 16)
  expect(manualTailMs(input)).toBe(250)
  input.fill(-1000, 16000 - 140 * 16, 16000)
  expect(manualTailMs(input)).toBe(0)
})

test.each([2, 32])('a split burst at frame %i stays on the neural rig and catches up', (count) => {
  const stream = new PictureTurn(true, false, true)
  stream.choose(count, true)
  let previous = count - 1
  const shown: number[] = []
  for (const delta of [0, 20, 40, 50, 70, 90, 110, 130]) {
    const elapsed = count * 40 + delta
    const available = delta < 50 ? count : count + 1 + Math.floor((delta - 50) / 12)
    expect(stream.tick(Math.floor(elapsed / 40), available)).toBe(true)
    const index = pictureAt(elapsed, available, [], [], previous)
    if (index !== previous) shown.push(index)
    previous = index
  }
  expect(shown).toEqual([count, count + 1, count + 2, count + 3])
})
