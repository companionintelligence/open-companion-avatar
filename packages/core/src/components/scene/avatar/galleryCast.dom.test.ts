import { afterEach, expect, it, vi } from 'vitest'
import { SCENES } from '../environment/scenes'
import { AvatarOptions, isRocketboxAvatar } from './AvatarOptions'

afterEach(() => {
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
