import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

it.each([
  // A generic web build, a self-hosted web build, and three shell variants.
  [false, false, false, true, true, false],
  [false, true, false, true, true, true],
  [false, false, true, true, false, true],
  [true, true, false, false, false, true],
  [true, false, true, true, false, true]
])(
  'gates studio and capture for store=%s mirror=%s packed=%s',
  async (store, mirror, packed, visible, capture, local) => {
    vi.stubEnv('VITE_POCKET_TEXT_PACKED', 'false')
    vi.stubEnv('VITE_MOBILE_STORE_BUILD', String(store))
    vi.stubEnv('VITE_POCKET_SELF_HOSTED', String(mirror))
    vi.stubEnv('VITE_POCKET_PACKED', String(packed))
    const policy = await import('./policy')
    expect(policy.studioEnabled).toBe(visible)
    expect(policy.canCapture).toBe(capture)
    expect(policy.mirrored).toBe(local)
  }
)

it.each([false, true])('uses only packaged text with store=%s', async (store) => {
  vi.stubEnv('VITE_MOBILE_STORE_BUILD', String(store))
  vi.stubEnv('VITE_POCKET_PACKED', 'false')
  vi.stubEnv('VITE_POCKET_TEXT_PACKED', 'true')
  vi.stubEnv('VITE_POCKET_SELF_HOSTED', 'false')
  const policy = await import('./policy')
  expect(policy.studioEnabled).toBe(!store)
  expect(policy.canCapture).toBe(false)
  expect(policy.mirrored).toBe(true)
  expect(policy.textOnly).toBe(true)
})
