import { render, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fieldScene } from './environment/live/episodes'
import { Scene3D } from './Scene3D'
import { sceneConfig, type SceneConfig } from './sceneTypes'

/** Who is in the scene, and parts of it whose files do not come. */
const { here, present, lost, canvas, xr } = await vi.hoisted(async () => {
  const [{ useEffect }, { EventDispatcher }] = await Promise.all([import('react'), import('three')])
  const here = new Set<string>()
  const present = (who: string) => () => {
    useEffect(() => {
      here.add(who)
      return () => void here.delete(who)
    }, [])
    return null
  }
  const lost = () => {
    throw new Error('lost')
  }
  const xr = Object.assign(new EventDispatcher(), {
    getCamera: () => null,
    getReferenceSpace: () => null,
    setFoveation: () => {},
    setReferenceSpaceType: () => {}
  })
  return { here, present, lost, canvas: document.createElement('canvas'), xr }
})
vi.mock('./avatar/AvatarModel', () => ({ AvatarModel: present('avatar') }))
vi.mock('./environment/scenes/rooms', () => ({ Room: present('room') }))
vi.mock('./environment/live/Guest', () => ({ default: present('guest') }))
vi.mock('./environment/live/Field', () => ({ default: lost }))
vi.mock('./environment/live/RoomPartner', () => ({ default: lost }))
// These need a graphics card, or a canvas to draw on.
vi.mock('./stage/Stage', () => ({ Stage: ({ children }: { children: ReactNode }) => children }))
vi.mock('./environment/StudioEnvironment', async (original) => ({
  ...(await original<typeof import('./environment/StudioEnvironment')>()),
  StudioEnvironment: () => null
}))
vi.mock('./rendering/PostProcessing', () => ({ PostProcessing: () => null }))
vi.mock('./rendering/AdaptivePicture', () => ({ AdaptivePicture: () => null }))
vi.mock('./rendering/RendererConfig', async (original) => ({
  ...(await original<typeof import('./rendering/RendererConfig')>()),
  configureRenderer: () => {},
  // A finished renderer in place of the options for one needs no WebGL.
  createWebGLContext: () => ({ render: () => {}, setSize: () => {}, setPixelRatio: () => {}, domElement: canvas, xr })
}))
// On localhost the scene starts a WebXR emulator, except in a native shell.
vi.mock('../../config/nativeShell', async (original) => ({
  ...(await original<typeof import('../../config/nativeShell')>()),
  isNativeShell: () => true
}))

const SIZE = { x: 0, y: 0, top: 0, left: 0, right: 1280, bottom: 720, width: 1280, height: 720 }

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    getParameter: () => 4096,
    getExtension: () => null
  } as unknown as null)
  // The canvas starts once it has been measured.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ ...SIZE, toJSON: () => SIZE })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly measured: () => void) {}
      observe = () => queueMicrotask(this.measured)
      unobserve = () => {}
      disconnect = () => {}
    }
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const find = (...who: string[]) => waitFor(() => expect([...here].sort()).toEqual(who), { timeout: 4_000 })

it('keeps everybody else where a second location or its cast does not come, and has the room again on the way back', async () => {
  const home: SceneConfig = { ...sceneConfig, environment: 'star-ferry' }
  const away: SceneConfig = { ...home, outing: fieldScene('star-ferry'), liveCast: { since: 0 } }
  const { rerender } = render(<Scene3D sceneConfig={home} />)
  await find('avatar', 'room')
  rerender(<Scene3D sceneConfig={away} />)
  await find('avatar', 'guest')
  rerender(<Scene3D sceneConfig={home} />)
  await find('avatar', 'room')
})
