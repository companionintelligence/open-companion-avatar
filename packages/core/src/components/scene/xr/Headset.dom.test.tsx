import { act, createRoot, extend } from '@react-three/fiber'
import { XR, type XRStore } from '@react-three/xr'
import * as THREE from 'three'
import { WebXRManager } from 'three/src/renderers/webxr/WebXRManager.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { emptyStage } from '@ci-avatar/engine/walk'
import { Headset } from './Headset'
import { createHeadsetStore } from './headsetStore'

type Draw = (time: number, frame?: object) => void
/** What the page, or the session that is on, has asked to be called with for its next picture. */
const next: { page?: Draw; headset?: Draw } = {}
let pictures = 0
let session: Session
let store: XRStore
let root: ReturnType<typeof createRoot>

const pose = {
  transform: {
    matrix: new THREE.Matrix4().toArray(),
    position: { x: 0, y: 1.6, z: 0 },
    orientation: { x: 0, y: 0, z: 0, w: 1 }
  },
  views: [],
  emulatedPosition: false
}

/** A session of a simulated headset with one controller. As in a browser, its frames refuse a space of another session. */
class Session extends EventTarget {
  readonly visibilityState = 'visible'
  readonly environmentBlendMode: string
  readonly renderState = {}
  readonly inputSources = [
    {
      handedness: 'right',
      targetRayMode: 'tracked-pointer',
      profiles: [],
      gripSpace: this.space(),
      targetRaySpace: this.space()
    }
  ]

  constructor(mode: string) {
    super()
    this.environmentBlendMode = mode === 'immersive-vr' ? 'opaque' : 'alpha-blend'
  }

  private space() {
    return Object.assign(new EventTarget(), { session: this })
  }

  async requestReferenceSpace() {
    return this.space()
  }

  updateRenderState() {}

  requestAnimationFrame(draw: Draw) {
    next.headset = draw
    return 1
  }

  cancelAnimationFrame() {
    delete next.headset
  }

  async end() {
    this.dispatchEvent(new Event('end'))
  }

  frame() {
    const find = (...spaces: { session: Session }[]) => {
      if (spaces.every(({ session }) => session === this)) return pose
      throw new DOMException('XRSpace and XRFrame sessions do not match.', 'InvalidStateError')
    }
    return { session: this, getViewerPose: find, getPose: find }
  }
}

beforeEach(async () => {
  vi.stubGlobal('requestAnimationFrame', (draw: Draw) => {
    next.page = draw
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', () => void delete next.page)
  vi.stubGlobal(
    'XRWebGLLayer',
    class {
      static getNativeFramebufferScaleFactor = () => 1
    }
  )
  // The controller's profile is still on its way.
  vi.stubGlobal('fetch', () => new Promise(() => {}))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(navigator, 'xr', {
    configurable: true,
    value: { requestSession: async (mode: string) => (session = new Session(mode)) }
  })

  const canvas = document.createElement('canvas')
  const nothing = () => {}
  // A finished renderer in place of the options for one needs no WebGL. What it does with a session is three's own.
  const gl = {
    domElement: canvas,
    render: () => void pictures++,
    getSize: nothing,
    setSize: nothing,
    getPixelRatio: nothing,
    setPixelRatio: nothing,
    getRenderTarget: nothing,
    setRenderTarget: nothing,
    setRenderTargetFramebuffer: nothing
  }
  const context = { getContextAttributes: () => ({ xrCompatible: true }) }
  Object.assign(gl, { xr: new WebXRManager(gl as never, context as never) })
  extend(THREE as never)
  root = createRoot(canvas)
  await root.configure({ gl: gl as never, size: { width: 4, height: 3, top: 0, left: 0 } })
  store = createHeadsetStore(false)
  await act(
    async () =>
      void root.render(
        <XR store={store}>
          <Headset stage={emptyStage} headHeight={() => 1.6} />
        </XR>
      )
  )
})
afterEach(async () => {
  await act(async () => root.unmount())
  store.destroy()
  Reflect.deleteProperty(navigator, 'xr')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** How many of the next three pictures come. After one that fails, nothing asks for another. */
async function drawn(where: 'page' | 'headset') {
  pictures = 0
  for (let i = 0; i < 3; i++) {
    const draw = next[where]
    delete next[where]
    await act(async () => draw?.(performance.now(), where === 'headset' ? session.frame() : undefined))
  }
  return pictures
}

it.each([
  ['a scene of ours', 'enterVR'],
  ['their own room', 'enterAR']
] as const)('shows %s each time that a visitor comes back to it', async (_, enter) => {
  for (let visit = 1; visit <= 3; visit++) {
    expect(await drawn('page')).toBe(3)
    await act(async () => void (await store[enter]()))
    expect(await drawn('headset')).toBe(3)
    await act(() => session.end())
  }
})
