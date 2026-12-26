import { act, advance, createRoot, extend, useFrame } from '@react-three/fiber'
import { Group } from 'three'
import { afterEach, expect, it, vi } from 'vitest'
import { director } from '../../../../services/stage'
import { Effects } from '../Effects'
import { sceneFor } from '../scenes'
import { ConcertStage } from './ConcertStage'
import type { Switch } from './concertStage/switches'

/** What the smoke is drawn by, in each frame. */
const drawn = vi.hoisted(() => [] as { on: number; calm: number; turned: boolean; since: number }[])
vi.mock('./concertStage/Plumes', () => ({
  Plumes: ({ puff }: { puff: Switch }) => {
    useFrame(() => {
      drawn.push({ on: puff.on.value, calm: puff.calm.value, turned: puff.turned, since: puff.since.value })
    })
    return null
  }
}))
vi.mock('./concertStage/Air', () => ({ Air: () => null }))
vi.mock('./concertStage/Boards', () => ({ Boards: () => null }))
vi.mock('./concertStage/Heads', () => ({ Heads: () => null }))
vi.mock('./concertStage/Sparks', () => ({ Sparks: () => null }))
vi.mock('../RoomLamp', () => ({ RoomLamp: () => null }))
vi.mock('../../../../services/stage/loopSound', () => ({
  playLoop: () => ({ level: () => {}, at: () => undefined, stop: () => {} }),
  readySound: () => () => {}
}))

extend({ Group })
afterEach(() => vi.restoreAllMocks())

it('draws the first smoke of a visit as smoke that has just begun', async () => {
  const canvas = document.createElement('canvas')
  const gl = { render: () => {}, setSize: () => {}, setPixelRatio: () => {}, domElement: canvas }
  const root = createRoot(canvas)
  await root.configure({ gl: gl as never, frameloop: 'never', size: { width: 4, height: 3, top: 0, left: 0 } })
  const using = vi.spyOn(director, 'using', 'get').mockReturnValue([])
  await act(async () => {
    root.render(
      <>
        <Effects scene={sceneFor('concert-stage')} />
        <ConcertStage small={false} />
      </>
    )
  })
  let time = 0
  const frame = () => act(async () => void advance((time += 1 / 60)))
  await frame()
  expect(drawn.at(-1)).toMatchObject({ on: 0, calm: 1, turned: false })
  using.mockReturnValue(['smoke'])
  await frame()
  // Drawn as one that has long been on, all of the cloud would stand there for this frame.
  expect(drawn.at(-1)).toMatchObject({ on: 1, calm: 0, turned: true })
  expect(drawn.at(-1)!.since).toBeLessThan(0.1)
  await frame()
  expect(drawn.at(-1)).toMatchObject({ on: 1, calm: 0, turned: false })
  await act(async () => root.unmount())
})
