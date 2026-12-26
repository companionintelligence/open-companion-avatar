import { act, advance, createRoot, extend } from '@react-three/fiber'
import { Group, Mesh } from 'three'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { sceneFor } from '../scenes'
import { roomName } from '../scenes/sceneSpec'
import { hasJourney } from './episodes'
import HouseLight from './HouseLight'

// The theatre of the Studio is drawn on canvases, which this page does not have.
vi.mock('../dioramas/kit', async (original) => {
  const kit = await original<typeof import('../dioramas/kit')>()
  kit.Kit.prototype.halo = () => {}
  return kit
})

extend({ Group, Mesh })
let root: ReturnType<typeof createRoot>
let store: ReturnType<ReturnType<typeof createRoot>['render']>
let time = 0

beforeEach(async () => {
  const canvas = document.createElement('canvas')
  // A finished renderer in place of the options for one needs no WebGL.
  const gl = { render: () => {}, setSize: () => {}, setPixelRatio: () => {}, domElement: canvas }
  root = createRoot(canvas)
  await root.configure({ gl: gl as never, frameloop: 'never', size: { width: 4, height: 3, top: 0, left: 0 } })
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
const seen = () => {
  let planted = false
  store.getState().scene.traverseVisible(({ name }) => (planted ||= name.startsWith('Planting')))
  return planted
}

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

it('keeps them as the cast comes and goes', async () => {
  await draw('kitchen', true)
  await draw('kitchen', true, true)
  expect(seen()).toBe(true)
  await draw('kitchen', true)
  expect(seen()).toBe(true)
})

it('has no room to wait for in the Studio', async () => {
  await draw('none', false, true)
  expect(seen()).toBe(true)
})
