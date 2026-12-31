import { act, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

// Before anything asks which app this is.
const android = await vi.hoisted(async () =>
  (await import('../../../packages/core/src/utils/useBack.fake')).fakeAndroid()
)

vi.mock('../../../packages/core/src/components/scene/avatar/AvatarModel', () => ({ AvatarModel: () => null }))
vi.mock('./App', () => ({ App: () => <p>The scene</p> }))
vi.mock('./duet/Duet', () => ({ Duet: () => <p>Two voices</p> }))
vi.mock('./room-replay/AvatarReplay', () => ({ AvatarReplay: () => <p>Room replay</p> }))

// The first test loads the whole app, which can take long on a busy machine.
vi.setConfig({ testTimeout: 60_000 })

beforeEach(() => {
  vi.resetModules()
  android.told.length = 0
  document.body.innerHTML = '<div id="root"></div>'
})

it.each([
  ['Two voices', '/?duet=1'],
  ['Room replay', '/?roomReplay=1']
])('%s is a page of its own, and Android’s Back returns from it to the scene', async (words, address) => {
  const returns = vi.spyOn(history, 'back').mockImplementation(() => {})
  history.pushState(null, '', address)
  await act(async () => void (await import('./main')))
  await screen.findByText(words)

  expect(android.back()).toBe(true)
  expect(returns).toHaveBeenCalled()
  returns.mockRestore()
})
