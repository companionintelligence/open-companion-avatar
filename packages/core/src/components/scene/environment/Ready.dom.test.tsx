import { act, createRoot, extend } from '@react-three/fiber'
import { Group, type Texture } from 'three'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { sendToGraphicsCard } from '../avatar/sendToGraphicsCard'
import { Ready } from './Ready'

/** The graphics card, which has taken everything once `there` is called. */
const card = vi.hoisted(() => ({ there: () => {}, signals: [] as AbortSignal[] }))
vi.mock('../avatar/sendToGraphicsCard', () => ({
  sendToGraphicsCard: vi.fn((_: unknown, { signal }: { signal: AbortSignal }) => {
    card.signals.push(signal)
    return new Promise<void>((done) => (card.there = done))
  })
}))

extend({ Group })
const pictures: Texture[] = []
let canvas: HTMLCanvasElement
let root: ReturnType<typeof createRoot>
let room: Group | null
const onReady = vi.fn()

beforeEach(async () => {
  vi.clearAllMocks()
  card.signals = []
  canvas = document.createElement('canvas')
  // A finished renderer in place of the options for one needs no WebGL.
  const gl = { render: () => {}, setSize: () => {}, setPixelRatio: () => {}, domElement: canvas }
  root = createRoot(canvas)
  await root.configure({ gl: gl as never, frameloop: 'never', size: { width: 4, height: 3, top: 0, left: 0 } })
  // A canvas is always there before what a room needs has been loaded.
  await act(async () => root.render(null))
  await act(async () =>
    root.render(
      <Ready pictures={pictures} onReady={onReady}>
        <group ref={(one) => void (room = one ?? room)} />
      </Ready>
    )
  )
})
afterEach(() => act(async () => root.unmount()))

const arrive = () => act(async () => card.there())

it('shows a room once the graphics card has all of it, and says so', async () => {
  expect(sendToGraphicsCard).toHaveBeenCalledWith(room!.parent, expect.objectContaining({ pictures }))
  expect(room!.parent!.visible).toBe(false)
  expect(onReady).not.toHaveBeenCalled()
  await arrive()
  expect(room!.parent!.visible).toBe(true)
  expect(onReady).toHaveBeenCalledTimes(1)
})

it('hides it again until a graphics card that lost everything has it back', async () => {
  await arrive()
  await act(async () => void canvas.dispatchEvent(new Event('webglcontextrestored')))
  expect(sendToGraphicsCard).toHaveBeenCalledTimes(2)
  expect(room!.parent!.visible).toBe(false)
  await arrive()
  expect(room!.parent!.visible).toBe(true)
})

it('shows a room at once to whoever comes back to it, and one that never was there only when it is', async () => {
  const [kitchen, workshop] = [{}, {}]
  const enter = (model: object) =>
    act(async () =>
      root.render(
        <Ready key={model === kitchen ? 'kitchen' : 'workshop'} model={model} onReady={onReady}>
          <group ref={(one) => void (room = one ?? room)} />
        </Ready>
      )
    )
  await enter(kitchen)
  expect(room!.parent!.visible).toBe(false)
  await arrive()
  await act(async () => root.render(null))
  onReady.mockClear()
  await enter(kitchen)
  expect(room!.parent!.visible).toBe(true)
  expect(onReady).toHaveBeenCalledTimes(1)
  // Its pictures have left the graphics card since, and are sent again.
  expect(card.signals.at(-1)!.aborted).toBe(false)
  await enter(workshop)
  expect(room!.parent!.visible).toBe(false)
})

it('sends no more of a room that is left before it was there', async () => {
  await act(async () => root.render(null))
  expect(card.signals.map(({ aborted }) => aborted)).toEqual([true])
  await arrive()
  expect(onReady).not.toHaveBeenCalled()
})
