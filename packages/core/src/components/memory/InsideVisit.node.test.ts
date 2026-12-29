import { expect, it } from 'vitest'
import { project, viewpoints } from './visitProjection'
it('chooses viewpoints on each independent island, avoiding the gap', () => {
  const p = viewpoints({
    openings: [],
    walls: [],
    outlines: [
      [
        [0, 0],
        [3, 0],
        [3, 2],
        [0, 2]
      ],
      [
        [8, 0],
        [10, 1],
        [8, 2]
      ]
    ]
  })
  expect(p).toHaveLength(6)
  expect(p.every(([x]) => (x > 0 && x < 3) || (x > 8 && x < 10))).toBe(true)
})
it('clips a fragment crossing the eye plane and omits the one behind it', () => {
  expect(
    project([
      [0, 0, -1],
      [0, 1, -2],
      [1, 1, -2]
    ])
  ).toBe('')
  const cut = project([
    [-1, -1, -1],
    [1, -1, 1],
    [1, 1, 1],
    [-1, 1, -1]
  ])
  expect(cut.split(' ')).toHaveLength(4)
  expect(cut.split(/[ ,]/).every((n) => Number.isFinite(Number(n)))).toBe(true)
})
