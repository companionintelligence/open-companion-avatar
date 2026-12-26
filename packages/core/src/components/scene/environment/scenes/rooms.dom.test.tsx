import { act, createRoot, extend } from '@react-three/fiber'
import type { ReactNode } from 'react'
import { DefaultLoadingManager, Group } from 'three'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EnvironmentPreset } from '../environmentTypes'
import { Room } from './rooms'

/** Tells the room that its walls, or its show, are on the graphics card. */
const ready = vi.hoisted(() => ({ walls: () => {}, show: () => {}, lost: false }))
vi.mock('@react-three/xr', () => ({ useXR: (pick: (state: object) => unknown) => pick({ mode: null }) }))
vi.mock('../BakedRoom', () => ({
  BakedRoom: ({ shown, onReady }: { shown: boolean; onReady: () => void }) => {
    ready.walls = onReady
    return <group name="walls" visible={shown} />
  }
}))
vi.mock('../Ready', () => ({
  Ready: ({ onReady, children }: { onReady: () => void; children: ReactNode }) => {
    ready.show = onReady
    return children
  }
}))
vi.mock('../twice', () => ({
  twice: (load: () => Promise<unknown>) => (ready.lost ? Promise.reject(new Error('lost')) : load())
}))
const show = vi.hoisted(() => () => <group name="show" />)
vi.mock('../shows/OldGate', () => ({ OldGate: show }))
vi.mock('../shows/NorthernLights', () => ({ NorthernLights: show }))
vi.mock('../shows/StarDeck', () => ({ StarDeck: show }))
vi.mock('../shows/ConcertStage', () => ({ ConcertStage: show }))
vi.mock('../Effects', () => ({ Effects: () => null }))
vi.mock('../Bay07', () => ({ Bay07: () => null }))
vi.mock('../DatacenterDiorama', () => ({ DatacenterDiorama: () => null }))
vi.mock('../../splats/LocalRoom', () => ({ LocalRoom: () => null }))

extend({ Group })
let root: ReturnType<typeof createRoot>
let store: ReturnType<ReturnType<typeof createRoot>['render']>

beforeEach(async () => {
  ready.lost = false
  const canvas = document.createElement('canvas')
  // A finished renderer in place of the options for one needs no WebGL.
  const gl = { render: () => {}, setSize: () => {}, setPixelRatio: () => {}, domElement: canvas }
  root = createRoot(canvas)
  await root.configure({ gl: gl as never, frameloop: 'never', size: { width: 4, height: 3, top: 0, left: 0 } })
})
afterEach(() => act(async () => root.unmount()))

const open = (id: EnvironmentPreset) => act(async () => void (store = root.render(<Room id={id} />)))
/** What there is to be seen. */
const seen = () => {
  const names: string[] = []
  store.getState().scene.traverseVisible(({ name }) => (name === 'walls' || name === 'show') && names.push(name))
  return names
}

it.each([
  ['old-gate', 'walls', 'show'],
  ['northern-lights', 'show', 'walls']
] as const)('shows the walls of %s and what is drawn besides them together: %s first', async (id, first, then) => {
  await open(id)
  expect(seen()).toEqual([])
  await act(async () => ready[first]())
  expect(seen()).toEqual([])
  await act(async () => ready[then]())
  expect(seen()).toEqual(['walls', 'show'])
})

/** What three.js hears about files, which is what the visitor is told of. */
function listen() {
  const heard: string[] = []
  for (const what of ['itemStart', 'itemError', 'itemEnd'] as const)
    vi.spyOn(DefaultLoadingManager, what).mockImplementation((file) => void heard.push(`${what} ${file}`))
  return heard
}

it('lets the visitor know that the rest is on its way', async () => {
  const heard = listen()
  await open('concert-stage')
  expect(heard).toEqual(['itemStart /assets/environments/concert-stage/show', 'itemEnd /assets/environments/concert-stage/show'])
  vi.restoreAllMocks()
})

it('shows the walls alone where the rest is lost, and lets the visitor know', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const heard = listen()
  ready.lost = true
  await open('star-deck')
  await act(async () => ready.walls())
  expect(seen()).toEqual(['walls'])
  expect(heard).toEqual(['itemStart', 'itemError', 'itemEnd'].map((what) => `${what} /assets/environments/star-deck/show`))
  vi.restoreAllMocks()
})

it('waits for nothing else where there are only walls', async () => {
  await open('kitchen')
  expect(seen()).toEqual([])
  await act(async () => ready.walls())
  expect(seen()).toEqual(['walls'])
})
