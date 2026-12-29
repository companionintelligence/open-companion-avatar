import { afterEach, expect, it, vi } from 'vitest'
import { installAndroidTourLayers } from './androidTourLayers'

afterEach(() => {
  document.getElementById('android-tour-layers')?.remove()
  document.body.replaceChildren()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('separates only the two Android tour overlays without moving their controls', () => {
  vi.stubEnv('VITE_MOBILE_STORE_BUILD', 'true')
  vi.stubGlobal('Capacitor', { getPlatform: () => 'android' })
  document.body.innerHTML = `
    <main class="viewport-container">
      <section class="bay-console"><button>Replay</button></section>
      <div class="cast-invite"></div>
      <div class="composer"></div>
    </main>
    <div class="cast-invite"></div>`

  const transform = (selector: string) => getComputedStyle(document.querySelector(selector)!).transform
  const untouched = ['main', 'button', '.composer', 'body > .cast-invite']
  const before = untouched.map(transform)
  installAndroidTourLayers()
  installAndroidTourLayers()
  expect(document.querySelectorAll('#android-tour-layers')).toHaveLength(1)
  expect(transform('.bay-console')).toBe('translateZ(0)')
  expect(transform('main > .cast-invite')).toBe('translateZ(0)')
  expect(untouched.map(transform)).toEqual(before)
})

it.each([
  ['true', 'ios'],
  ['true', 'web'],
  ['true', undefined],
  ['false', 'android']
])('leaves other builds untouched (store=%s, platform=%s)', (store, platform) => {
  vi.stubEnv('VITE_MOBILE_STORE_BUILD', store)
  if (platform) vi.stubGlobal('Capacitor', { getPlatform: () => platform })
  installAndroidTourLayers()
  expect(document.getElementById('android-tour-layers')).toBeNull()
})
