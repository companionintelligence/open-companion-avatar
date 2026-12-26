import { act, createRoot, extend } from '@react-three/fiber'
import { Group } from 'three'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { enterStage, setStageStatus } from '../../../services/stage'
import { readySound } from '../../../services/stage/loopSound'
import { Effects } from './Effects'
import { sceneFor } from './scenes'

const rung = vi.hoisted(() => vi.fn())
vi.mock('../../../services/stage/loopSound', () => ({
  playLoop: () => ({ level: () => {}, at: () => undefined, stop: () => {} }),
  readySound: vi.fn(() => rung)
}))
vi.mock('./RoomLamp', () => ({ RoomLamp: () => null }))

extend({ Group })
const lake = sceneFor('northern-lights')
let root: ReturnType<typeof createRoot>

const open = async (using: string[]) => {
  setStageStatus({ using })
  await act(async () => void root.render(<Effects scene={lake} />))
}
const turn = (using: string[]) => act(async () => setStageStatus({ using }))

beforeEach(async () => {
  rung.mockClear()
  const canvas = document.createElement('canvas')
  // A finished renderer in place of the options for one needs no WebGL.
  const gl = { render: () => {}, setSize: () => {}, setPixelRatio: () => {}, domElement: canvas }
  root = createRoot(canvas)
  await root.configure({ gl: gl as never, frameloop: 'never', size: { width: 4, height: 3, top: 0, left: 0 } })
})
afterEach(async () => {
  await act(async () => root.unmount())
  setStageStatus({ using: [] })
})

it('rings the bell under the hand that wakes the sky, and that calms it down again', async () => {
  await open([])
  expect(readySound).toHaveBeenCalledWith(lake.effects?.aurora.struck)
  expect(rung).not.toHaveBeenCalled()
  await turn(['aurora'])
  expect(rung).toHaveBeenCalledTimes(1)
  const [{ x, y, z }] = rung.mock.lastCall!
  expect([x, y, z]).toEqual(lake.stage.things.find(({ id }) => id === 'aurora')?.use?.hand)
  await turn(['aurora', 'crystals'])
  expect(rung).toHaveBeenCalledTimes(1)
  await turn(['crystals'])
  expect(rung).toHaveBeenCalledTimes(2)
})

it('rings nothing for a visitor who comes in while the sky is awake', async () => {
  await open(['aurora'])
  expect(rung).not.toHaveBeenCalled()
})

it('rings nothing as another avatar comes in and finds the sky asleep, and rings for that one too', async () => {
  await open(['aurora'])
  await act(async () => enterStage(lake.stage))
  expect(rung).not.toHaveBeenCalled()
  await turn(['aurora'])
  expect(rung).toHaveBeenCalledTimes(1)
})
