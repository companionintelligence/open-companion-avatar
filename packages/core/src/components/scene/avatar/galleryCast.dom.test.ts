import { afterEach, expect, it, vi } from 'vitest'
import { SCENES } from '../environment/scenes'
import { AvatarOptions, isRocketboxAvatar } from './AvatarOptions'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  window.history.replaceState({}, '', '/')
  window.localStorage.clear()
})

async function guest(address: string) {
  window.history.replaceState({}, '', address)
  vi.resetModules()
  return (await import('./avatarState')).AvatarState.get().selectedModel
}

it.each(['/', '/?gallery=scenes', ...SCENES.map((s) => '/?env=' + s.id)])(
  'opens a realistic default at %s',
  async (address) => {
    expect(isRocketboxAvatar(await guest(address))).toBe(true)
  }
)

it('preserves a personal choice on return to the main app', async () => {
  localStorage.setItem('ci_avatar_selected_model', AvatarOptions.Lena)
  expect(await guest('/')).toBe(AvatarOptions.Lena)
})

it.each(['jack', 'jane', 'john', 'sasha'])('previews %s on a standalone link without saving it', async (name) => {
  localStorage.setItem('ci_avatar_selected_model', AvatarOptions.Lena)
  expect(await guest('/?portrait=' + name)).toBe('orb:' + name)
  expect(localStorage.getItem('ci_avatar_selected_model')).toBe(AvatarOptions.Lena)
  expect(await guest('/')).toBe(AvatarOptions.Lena)
})

it('leaves a new browser without a saved selection', async () => {
  expect(await guest('/index.html?portrait=john')).toBe('orb:john')
  expect(localStorage.getItem('ci_avatar_selected_model')).toBeNull()
})

it.each([
  '',
  'John',
  'other',
  'orb:john',
  'local-1',
  'john%20',
  '%zz',
  'john&portrait=john',
  'john&portrait=jane',
  'https://example.org/model.glb',
  'john&live=june',
  'john&visits',
  'john&gallery=scenes',
  'john#spatial?visit',
  'john&presenter=jack',
  'john&duet'
])('ignores a malformed, unlisted or combined portrait query %s', async (value) => {
  localStorage.setItem('ci_avatar_selected_model', AvatarOptions.Lena)
  expect(await guest('/?portrait=' + value)).toBe(AvatarOptions.Lena)
})

it('keeps authored rooms and special paths independent of a portrait link', async () => {
  for (const route of ['/?env=retrofutura', '/?env=datacenter-1970s', '/?env=gaussian-workshop', '/live']) {
    const original = await guest(route)
    expect(await guest(route + (route.includes('?') ? '&' : '?') + 'portrait=john')).toBe(original)
  }
})

it.each(['Capacitor', '__TAURI_INTERNALS__'])('ignores portrait links in %s', async (shell) => {
  vi.stubGlobal(shell, { isNativePlatform: () => true })
  localStorage.setItem('ci_avatar_selected_model', AvatarOptions.Lena)
  expect(await guest('/?portrait=john')).toBe(AvatarOptions.Lena)
})

it.each(['VITE_MOBILE_STORE_BUILD', 'VITE_JUNE_STORE'])('ignores portrait links in %s builds', async (flag) => {
  vi.stubEnv(flag, 'true')
  localStorage.setItem('ci_avatar_selected_model', AvatarOptions.Lena)
  expect(await guest('/?portrait=john')).toBe(AvatarOptions.Lena)
})
