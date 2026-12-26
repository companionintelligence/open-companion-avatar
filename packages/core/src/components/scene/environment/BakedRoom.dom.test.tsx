import { act, advance, createRoot, extend } from '@react-three/fiber'
import { Group, Object3D } from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { director, enterStage } from '../../../services/stage'
import { BakedRoom } from './BakedRoom'

const model = vi.hoisted(() => ({ scene: undefined as unknown }))
vi.mock('@react-three/drei', () => ({
  Bvh: ({ children }: { children: React.ReactNode }) => children,
  useGLTF: () => model
}))
vi.mock('./StudioEnvironment', () => ({
  EnvironmentBoundary: ({ children }: { children: React.ReactNode }) => children
}))
vi.mock('./Ready', () => ({ Ready: ({ children }: { children: React.ReactNode }) => children }))
vi.mock('./pictures', () => ({ usePictures: Object.assign(() => [], { preload: () => {} }) }))

extend({ Group })
let root: ReturnType<typeof createRoot>
let bell: Object3D
let time = 0

/** The most and the least that the bell is out in the next seconds, radians. */
function out(seconds: number) {
  const seen: number[] = []
  for (let i = 0; i < seconds * 60; i++) {
    advance((time += 1 / 60))
    seen.push(bell.rotation.z)
  }
  return { most: Math.max(...seen), least: Math.min(...seen) }
}

const still = { most: expect.closeTo(0), least: expect.closeTo(0) }

async function open(using: string[], calm = false) {
  director.using = using
  vi.stubGlobal('matchMedia', () => ({ matches: calm }))
  const scene = new Group()
  bell = new Object3D()
  bell.userData = { swing: [0, 0, 0.3], thing: 'aurora' }
  scene.add(bell)
  // The room draws a copy of what was loaded.
  model.scene = { clone: () => scene }
  await act(async () => void root.render(<BakedRoom model="/lake.glb" lights={[]} />))
}

beforeEach(async () => {
  const canvas = document.createElement('canvas')
  // A finished renderer in place of the options for one needs no WebGL.
  const gl = { render: () => {}, setSize: () => {}, setPixelRatio: () => {}, domElement: canvas }
  root = createRoot(canvas)
  await root.configure({ gl: gl as never, frameloop: 'never', size: { width: 4, height: 3, top: 0, left: 0 } })
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
  director.using = []
})

describe('a bell in a room', () => {
  it('swings to both sides when it is rung, less and less, and hangs still again', async () => {
    await open([])
    expect(out(1)).toEqual(still)
    director.using = ['aurora']
    const [first, , later] = [out(1), out(1), out(1)]
    expect(first.most).toBeGreaterThan(0.2)
    expect(first.most).toBeLessThan(0.3)
    expect(first.least).toBeLessThan(-0.15)
    expect(later.most).toBeLessThan(first.most / 2)
    out(6)
    expect(out(1)).toEqual(still)
    director.using = []
    expect(out(1).most).toBeGreaterThan(0.2)
  })

  it('hangs still for one who comes in while its thing is on', async () => {
    await open(['aurora'])
    expect(out(1)).toEqual(still)
  })

  it('hangs still as a new visit begins, which leaves everything off, and swings in that one too', async () => {
    await open(['aurora'])
    expect(out(1)).toEqual(still)
    enterStage(director.stage)
    expect(director.using).toEqual([])
    expect(out(1)).toEqual(still)
    director.using = ['aurora']
    expect(out(1).most).toBeGreaterThan(0.2)
  })

  it('hangs still for one who asked for less motion', async () => {
    await open([], true)
    expect(out(1)).toEqual(still)
    director.using = ['aurora']
    expect(out(1)).toEqual(still)
  })
})
