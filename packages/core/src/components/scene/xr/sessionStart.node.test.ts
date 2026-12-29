import { expect, test, vi } from 'vitest'
import type { XRStore } from '@react-three/xr'
import { manageSessions } from './sessionStart'

function setup() {
  const store = { setWebXRManager: vi.fn(), destroy: vi.fn() } as unknown as XRStore
  const manager = { setSession: vi.fn(async (_session: XRSession) => {}) }
  const connect = () => store.setWebXRManager(manager as unknown as Parameters<XRStore['setWebXRManager']>[0])
  const session = Object.assign(new EventTarget(), { end: vi.fn(async () => {}) }) as unknown as XRSession
  const request = vi.fn(async (_mode: XRSessionMode) => session)
  const release = manageSessions(store, request)
  connect()
  return { store, manager, session, request, release }
}

test('releases an acquired session on renderer rejection and permits an immediate retry', async () => {
  const { store, manager, session, request } = setup()
  manager.setSession.mockRejectedValueOnce(new Error('No WebGL binding'))
  await expect(store.enterAR()).rejects.toThrow('No WebGL binding')
  expect(session.end).toHaveBeenCalledTimes(1)
  await expect(store.enterVR()).resolves.toBe(session)
  expect(request.mock.calls).toEqual([['immersive-ar'], ['immersive-vr']])
})

test('one outstanding prompt and no late renderer attachment after disposal', async () => {
  const { store, manager, session, request } = setup()
  const pending = store.enterAR()
  const competing = store.enterVR()
  store.destroy()
  await expect(competing).rejects.toThrow(/progress/)
  await expect(pending).rejects.toThrow(/closed/)
  expect(request).toHaveBeenCalledTimes(1)
  expect(manager.setSession).not.toHaveBeenCalled()
  expect(session.end).toHaveBeenCalledTimes(1)
})

test('an end event during renderer setup cannot be reported as a live session', async () => {
  const { store, manager, session } = setup()
  manager.setSession.mockImplementationOnce(async () => {
    session.dispatchEvent(new Event('end'))
  })
  await expect(store.enterAR()).rejects.toThrow(/closed/)
  expect(session.end).not.toHaveBeenCalled()
})

test('unmount revokes an unanswered permission prompt without disabling a later remount', async () => {
  const { store, manager, session, release } = setup()
  const pending = store.enterAR()
  await release()
  await expect(pending).rejects.toThrow(/closed/)
  expect(manager.setSession).not.toHaveBeenCalled()
  expect(session.end).toHaveBeenCalledTimes(1)
  await expect(store.enterVR()).resolves.toBe(session)
})
