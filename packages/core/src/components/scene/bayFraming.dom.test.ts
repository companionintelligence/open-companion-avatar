import { act, renderHook } from '@testing-library/react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { afterEach, expect, it, vi } from 'vitest'
import type { HeadView } from './avatar/headLocate'
import type { CameraView, Framing } from './bayFraming'
import { useCameraFraming } from './useCameraFraming'

/** The view until the head is found. */
const standIn: HeadView = { cameraTarget: [0, 1.4, 0], cameraPosition: [0, 1.6, 2.3] }

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function mount(ensemble?: CameraView, museum = false) {
  vi.useFakeTimers()
  const camera = new THREE.PerspectiveCamera(50)
  const orbit = new OrbitControls(camera, document.createElement('div'))
  orbit.minDistance = 0.5
  orbit.enableDamping = true
  const controls = { current: orbit }
  const world = { current: new THREE.Group() }
  const { result, rerender, unmount } = renderHook(
    ({ shot, xr }: { shot: Framing; xr: boolean }) =>
      useCameraFraming(xr ? null : camera, controls, world, standIn, shot, -0.24, undefined, ensemble, museum),
    { initialProps: { shot: 'room' as Framing, xr: false } }
  )
  act(() => result.current.frameHead([0, 1.405, 0], [0, 1.6, 2.27]))
  const select = (shot: Framing, xr = false) => rerender({ shot, xr })
  return { camera, orbit, select, result, unmount }
}

it('frames the cast in a museum room and keeps June clear of the controls on close-ups', () => {
  const ensemble: CameraView = { target: [0.4, 1, 0], position: [0.4, 1.62, 3.65] }
  const { camera, orbit, select } = mount(ensemble, true)
  expect(camera.position.z).toBeCloseTo(3.65)
  expect(orbit.target.x).toBeCloseTo(0.4)
  select('head')
  vi.advanceTimersByTime(700)
  expect(camera.position.z).toBeCloseTo(0.73)
  expect(orbit.target.x).toBeCloseTo(-0.44 * 0.73 / 2.27)
  select('room')
  vi.advanceTimersByTime(700)
  expect(camera.position.z).toBeCloseTo(3.65)
  expect(orbit.target.x).toBeCloseTo(0.4)
})

it('moves the camera and orbit pivot together and replaces a pending shot from its current position', () => {
  const { camera, orbit, select, result } = mount()
  select('head')
  expect(camera.position.z).toBeCloseTo(2.27)
  vi.advanceTimersByTime(280)
  expect(camera.position.z).toBeCloseTo(1.5, 0)
  expect(orbit.target.x).toBeGreaterThan(-0.24)
  const halfway = camera.position.clone()
  select('upper')
  expect(camera.position.distanceTo(halfway)).toBeLessThan(0.001)
  vi.advanceTimersByTime(700)
  expect(camera.position.z).toBeCloseTo(1.04)
  expect(orbit.target.y).toBeCloseTo(1.45)
  expect(orbit.enableDamping).toBe(true)
  act(() => result.current.recenter())
  expect(camera.position.z).toBeCloseTo(1.04)
  select('room')
  vi.advanceTimersByTime(700)
  expect(camera.position.z).toBeCloseTo(2.27)
  expect(orbit.target.x).toBeCloseTo(-0.24)
})

it('yields to a manual gesture and cancels pending motion on XR entry and unmount', () => {
  const { camera, orbit, select, unmount } = mount()
  select('head')
  vi.advanceTimersByTime(160)
  orbit.dispatchEvent({ type: 'start' })
  const interrupted = camera.position.clone()
  vi.advanceTimersByTime(800)
  expect(camera.position).toEqual(interrupted)
  select('full')
  vi.advanceTimersByTime(160)
  select('full', true)
  const parked = camera.position.clone()
  select('mid', true)
  vi.advanceTimersByTime(800)
  expect(camera.position).toEqual(parked)
  select('mid')
  expect(camera.position.z).toBeCloseTo(1.47)
  select('head')
  unmount()
  vi.advanceTimersByTime(800)
  expect(camera.position.z).toBeCloseTo(1.47)
})

it('cuts instead of passing through the avatar or ignoring reduced motion', () => {
  const { camera, select } = mount()
  camera.position.z *= -1
  select('head')
  expect(camera.position.z).toBeCloseTo(0.73)
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion') }))
  select('room')
  expect(camera.position.z).toBeCloseTo(2.27)
})
