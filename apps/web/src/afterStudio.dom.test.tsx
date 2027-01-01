import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { AppConfigState, GalleryState, initialAppConfig, LLMSettingsState } from '@ci-avatar/core'
import { setStageStatus } from '../../../packages/core/src/services/stage'
import { App } from './App'
import { rememberOnboarded } from './lib/onboardingFlag'

vi.mock('../../../packages/core/src/components/scene/Viewport3D', () => ({ Viewport3D: () => null }))
vi.mock('../../../packages/core/src/components/scene/Scene3D', () => ({ Scene3D: () => null }))
vi.mock('../../../packages/core/src/components/scene/avatar/AvatarModel', () => ({ AvatarModel: () => null }))
vi.mock('./studio/Studio', () => ({ default: ({ close }: { close: () => void }) => <button onClick={close}>Close the Studio</button> }))
vi.setConfig({ testTimeout: 60_000 })

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)))
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
  vi.stubGlobal('innerWidth', 390)
  AppConfigState.set(initialAppConfig)
  LLMSettingsState.set((state) => ({ ...state, llm_provider: 'script' }))
  localStorage.clear()
  rememberOnboarded()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('one press closes the gallery that was opened again after the Studio', async () => {
  history.replaceState(null, '', '/')
  render(<App />)
  act(() => setStageStatus({ ready: true }))
  await settle()
  fireEvent.click(screen.getByRole('button', { name: 'Open the gallery' }))
  await settle()
  fireEvent.click(await screen.findByRole('button', { name: /^Avatar Studio/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Close the Studio' }))
  await settle()
  const address = new URLSearchParams(location.search).get('gallery')
  fireEvent.click(screen.getByRole('button', { name: 'Open the gallery' }))
  await settle()
  fireEvent.click(screen.getByRole('button', { name: 'Close the gallery' }))
  await settle()
  expect({ address, open: GalleryState.get().open }).toEqual({ address: null, open: false })
})
