import { afterEach, expect, it, vi } from 'vitest'
import { createHeadsetStore } from './headsetStore'

vi.mock('./Inputs', () => ({ Controller: () => null, Hand: () => null }))

afterEach(() => {
  vi.unstubAllEnvs()
  Reflect.deleteProperty(navigator, 'xr')
})

/**
 * When the library goes to start its emulated headset. It looks for a real one first, and finds one here, so that none
 * starts in this test.
 */
function starts() {
  const isSessionSupported = vi.fn(async () => true)
  Object.defineProperty(navigator, 'xr', { configurable: true, value: { isSessionSupported } })
  const store = createHeadsetStore(true)
  const byItself = isSessionSupported.mock.calls.length
  window.dispatchEvent(new KeyboardEvent('keydown', { altKey: true, metaKey: true, code: 'KeyE' }))
  const atShortcut = isSessionSupported.mock.calls.length - byItself
  store.destroy()
  return { byItself: byItself > 0, atShortcut: atShortcut > 0 }
}

it('starts the emulated headset on the development server, at localhost by itself and at Alt+Meta+E', () => {
  expect(starts()).toEqual({ byItself: true, atShortcut: true })
})

it('never starts it in a build, whatever a visitor presses', () => {
  vi.stubEnv('DEV', false)
  expect(starts()).toEqual({ byItself: false, atShortcut: false })
})
