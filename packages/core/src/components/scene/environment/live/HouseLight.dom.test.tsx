import { act, advance, createRoot, extend } from '@react-three/fiber'
import { Group, Mesh, type Object3D } from 'three'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { sendToGraphicsCard } from '../../avatar/sendToGraphicsCard'
import { sceneFor } from '../scenes'
import { roomName } from '../scenes/sceneSpec'
import { hasJourney } from './episodes'
import HouseLight from './HouseLight'

/** The graphics card has everything at once, or while it is `slow` once `there` is called. */
const card = vi.hoisted(() => ({ slow: false, there: () => {} }))
vi.mock('../../avatar/sendToGraphicsCard', () => ({
  sendToGraphicsCard: vi.fn(() => (card.slow ? new Promise<void>((done) => (card.there = done)) : Promise.resolve()))
}))
// The theatre of the Studio is drawn on canvases, which this page does not have.
vi.mock('../dioramas/kit', async (original) => {
  const kit = await original<typeof import('../dioramas/kit')>()
  const { Sprite } = await import('three')
  kit.Kit.prototype.halo = () => new Sprite()
  return kit
})

extend({ Group, Mesh })
let canvas: HTMLCanvasElement
let root: ReturnType<typeof createRoot>
let store: ReturnType<ReturnType<typeof createRoot>['render']>
let time = 0

async function start(kind = {}) {
  canvas = document.createElement('canvas')
  // A finished renderer in place of the options for one needs no WebGL.
  const gl = { render: () => {}, setSize: () => {}, setPixelRatio: () => {}, domElement: canvas, ...kind }
  root = createRoot(canvas)
  await root.configure({ gl: gl as never, frameloop: 'never', size: { width: 4, height: 3, top: 0, left: 0 } })
}
beforeEach(() => {
  vi.clearAllMocks()
  card.slow = false
  return start()
})
afterEach(() => act(async () => root.unmount()))

/** A picture of the page: `room` says whether the walls are there to be seen. */
async function draw(id: 'kitchen' | 'workshop' | 'none', room: boolean, live = false) {
  const scene = sceneFor(id)
  if (!hasJourney(scene)) throw new Error(id)
  await act(async () => {
    store = root.render(
      <>
        {id !== 'none' && (
          <group name={roomName}>
            <mesh visible={room} />
          </group>
        )}
        <HouseLight scene={scene} live={live} />
      </>
    )
  })
  advance((time += 1 / 60))
}
const arrive = async () => {
  await act(async () => card.there())
  advance((time += 1 / 60))
}
const count = (what: (part: Object3D) => boolean, whole: Object3D = store.getState().scene) => {
  let found = 0
  whole.traverseVisible((part) => void (what(part) && found++))
  return found
}
const seen = () => count(({ name }) => name.startsWith('Planting')) > 0
const lamps = (whole?: Object3D) => count((part) => 'isLight' in part, whole)

it('shows the plants with their room, and not before it', async () => {
  await draw('kitchen', false)
  expect(seen()).toBe(false)
  await draw('kitchen', true)
  expect(seen()).toBe(true)
})

it('waits again for the next room, and for one that the graphics card has lost', async () => {
  await draw('kitchen', true)
  expect(seen()).toBe(true)
  await draw('workshop', false)
  expect(seen()).toBe(false)
  await draw('workshop', true)
  expect(seen()).toBe(true)
  await draw('workshop', false)
  expect(seen()).toBe(false)
})

// Left to the picture that first shows them, their shaders would stop the page for a tenth of a second.
it('shows them once the graphics card has them, in each room and after it has lost everything', async () => {
  card.slow = true
  await draw('kitchen', true)
  expect(seen()).toBe(false)
  await arrive()
  expect(seen()).toBe(true)
  await draw('workshop', true)
  expect(seen()).toBe(false)
  await arrive()
  expect(seen()).toBe(true)
  await act(async () => void canvas.dispatchEvent(new Event('webglcontextrestored')))
  await draw('workshop', true)
  expect(seen()).toBe(false)
  await arrive()
  expect(seen()).toBe(true)
})

it('keeps them as the cast comes and goes', async () => {
  await draw('kitchen', true)
  card.slow = true
  await draw('kitchen', true, true)
  expect(seen()).toBe(true)
  await draw('kitchen', true)
  expect(seen()).toBe(true)
})

// One lamp more or fewer has every shader of the page built anew.
it('has the lamps of the cast lit from the start, and sends none of them ahead', async () => {
  card.slow = true
  await draw('kitchen', false, true)
  expect([seen(), lamps()]).toEqual([false, 2])
  await arrive()
  await draw('kitchen', true, true)
  expect([seen(), lamps()]).toEqual([true, 2])
  // The renderer counts those of what it is sent besides those of the page.
  const [sent] = vi.mocked(sendToGraphicsCard).mock.lastCall!
  expect(lamps(sent)).toBe(0)
})

it('does not ask WebGPU, which cannot say what it has', async () => {
  await act(async () => root.unmount())
  await start({ isWebGPURenderer: true })
  await draw('kitchen', true)
  expect(sendToGraphicsCard).not.toHaveBeenCalled()
  expect(seen()).toBe(true)
})

it('has no room to wait for in the Studio', async () => {
  await draw('none', false, true)
  expect(seen()).toBe(true)
})
