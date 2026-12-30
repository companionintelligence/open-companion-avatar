import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { WebGLRenderer } from 'three'
import type { PresenterSession } from './session'
import { usePresence } from './usePresence'

const previous = location.href
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  history.replaceState(null, '', previous)
})

async function setup() {
  history.replaceState(null, '', '?presenter=sasha&latency=balanced&mode=holo')
  const session = {
    interrupt: vi.fn(),
    discard: vi.fn(),
    setXRClock: vi.fn(),
  }
  const room = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
    end: vi.fn(async () => { room.dispatchEvent(new Event('end')) }),
  })
  const xr = Object.assign(new EventTarget(), {
    requestSession: vi.fn(async () => room),
    isSessionSupported: async () => true,
  })
  const renderer = { xr: { setSession: vi.fn(async () => {}), setReferenceSpaceType: vi.fn() } }
  vi.stubGlobal('navigator', { xr })
  const hook = renderHook(() => usePresence(session as unknown as PresenterSession, true))
  await act(async () => hook.result.current.onRenderer(renderer as unknown as WebGLRenderer))
  return { ...hook, room, xr, renderer, session }
}

test('switching from Holo to Flat preserves the comparison and current conversation', async () => {
  const { result, session, xr } = await setup()
  expect(result.current.mode).toBe('holo')
  act(() => result.current.setCompare(true))
  act(() => result.current.select('flat'))
  expect(result.current.compare).toBe(true)
  expect(location.search).toBe('?presenter=sasha&latency=balanced&mode=flat')
  expect(session.interrupt).not.toHaveBeenCalled()
  expect(xr.requestSession).not.toHaveBeenCalled()
})

test('placement stays in floor space across XR views, leaving restores desktop placement', async () => {
  const { result, room, session, xr } = await setup()
  act(() => result.current.place([0.4, 0, -0.2]))
  await act(() => result.current.enter())
  expect(result.current.immersive).toBe(true)
  expect(session.setXRClock).toHaveBeenCalledWith(room)
  act(() => result.current.place([1, 0, -2]))
  act(() => result.current.select('flat'))
  expect(result.current.anchor).toEqual([1, 0, -2])
  expect(xr.requestSession).toHaveBeenCalledOnce()
  expect(session.discard).not.toHaveBeenCalled()
  room.visibilityState = 'hidden'
  act(() => { room.dispatchEvent(new Event('visibilitychange')) })
  expect(session.discard).toHaveBeenCalledOnce()
  expect(session.interrupt).toHaveBeenCalledOnce()
  await act(() => room.end())
  expect(session.setXRClock).toHaveBeenLastCalledWith(undefined)
  expect(result.current.immersive).toBe(false)
  expect(result.current.anchor).toEqual([0.4, 0, -0.2])
})

test('declining AR keeps the preview in place and does not start or stop speech', async () => {
  const { result, xr, session } = await setup()
  xr.requestSession.mockRejectedValueOnce(new Error('Permission denied'))
  await act(() => result.current.enter())
  expect(result.current.error).toMatch(/preview/)
  expect(result.current.immersive).toBe(false)
  expect(session.interrupt).not.toHaveBeenCalled()
})

test('a late headset grant is closed if the presenter has gone away', async () => {
  const { result, unmount, room, renderer } = await setup()
  await act(async () => {
    const request = result.current.enter()
    unmount()
    await request
  })
  expect(room.end).toHaveBeenCalledOnce()
  expect(renderer.xr.setSession).not.toHaveBeenCalled()
})
