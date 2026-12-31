import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Before anything asks which app this is.
const android = await vi.hoisted(async () =>
  (await import('../../../packages/core/src/utils/useBack.fake')).fakeAndroid()
)

import {
  AppConfigState,
  closeCrisisHelp,
  GalleryState,
  initialAppConfig,
  LLMSettingsState,
  MuseumView,
  offerCrisisHelp
} from '@ci-avatar/core'

import { setStageStatus } from '../../../packages/core/src/services/stage'
import { App } from './App'
import { rememberOnboarded } from './lib/onboardingFlag'

/**
 * The Android app, opened on a phone, with the 3D scene left out. Back closes what was opened last. Only a page on
 * which nothing is open leaves the app.
 */
vi.mock('../../../packages/core/src/components/scene/Viewport3D', () => ({ Viewport3D: () => null }))
vi.mock('../../../packages/core/src/components/scene/Scene3D', () => ({ Scene3D: () => null }))
vi.mock('../../../packages/core/src/components/scene/avatar/AvatarModel', () => ({ AvatarModel: () => null }))

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)))

/** Presses Back. False: Android left the app. */
const back = async () => {
  let stayed = false
  act(() => {
    stayed = android.back()
  })
  await settle()
  return stayed
}

const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}

const open = async (address = '/') => {
  history.replaceState(null, '', address)
  render(<App />)
  act(() => setStageStatus({ ready: true }))
  await settle()
}

/** The page of a phone. Its keyboard leaves 480 of 844. The chat closes beside it, and comes back when it goes. */
const page = async (height: number) => {
  Object.defineProperties(document.documentElement, {
    clientWidth: { configurable: true, value: 390 },
    clientHeight: { configurable: true, value: height }
  })
  act(() => void window.dispatchEvent(new Event('resize')))
  await settle()
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
  vi.stubGlobal('innerWidth', 390)
  Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 })
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  AppConfigState.set(initialAppConfig)
  LLMSettingsState.set((settings) => ({ ...settings, llm_provider: 'script' }))
  localStorage.clear()
  rememberOnboarded()
})

afterEach(() => {
  cleanup()
  closeCrisisHelp()
  GalleryState.set((prev) => ({ ...prev, open: false }))
  MuseumView.set({})
  history.replaceState(null, '', '/')
  for (const side of ['clientWidth', 'clientHeight']) Reflect.deleteProperty(document.documentElement, side)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Back in the Android app', () => {
  it('leaves the app when nothing is open', async () => {
    await open()
    expect(await back()).toBe(false)
  })

  it.each([
    ['the gallery', 'Open the gallery', () => screen.queryByRole('region', { name: 'Gallery' })],
    ['the chat', 'Show Chat', () => screen.queryByRole('button', { name: 'Hide Chat' })],
    ['the moves', 'Show moves', () => screen.queryByRole('button', { name: 'Hide moves' })],
    ['the live cast', 'Live cast', () => screen.queryByRole('region', { name: 'Live cast' })],
    ['what a person can do', 'Interact with Oscar', () => screen.queryByRole('dialog', { name: 'Actions for Oscar' })]
  ])('closes %s first', async (_what, button, shown) => {
    await open()
    expect(shown()).toBeNull()
    await press(button)
    expect(shown()).not.toBeNull()

    expect(await back()).toBe(true)
    expect(shown()).toBeNull()
    expect(await back()).toBe(false)
  })

  it('closes the settings, then the controls that they were opened from', async () => {
    await open()
    await press('Show Controls')
    await press('Settings')
    expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeNull()

    expect(await back()).toBe(true)
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Hide Controls' })).not.toBeNull()
    expect(await back()).toBe(true)
    expect(screen.queryByRole('button', { name: 'Hide Controls' })).toBeNull()
    expect(await back()).toBe(false)
  })

  it('closes the settings before the chat behind them, which comes back when a phone’s keyboard goes', async () => {
    await page(844)
    await open()
    await press('Show Chat')
    await press('Show Controls')
    await press('Settings')
    // Somebody types an address there.
    await page(480)
    await page(844)
    expect(await back()).toBe(true)
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Hide Chat' })).not.toBeNull()
  })

  it('refuses a question, and closes the card with help, before the chat that came back behind them', async () => {
    vi.stubGlobal('SpeechRecognition', class {})
    await page(844)
    await open()
    await press('Show Chat')
    await page(480)
    act(() => offerCrisisHelp('I want to kill myself'))
    await press('Tap to listen')
    await page(844)
    const shown = () => ({
      question: !!screen.queryByRole('alertdialog'),
      help: !!document.querySelector('[data-above-sheets]'),
      chat: !!screen.queryByRole('button', { name: 'Hide Chat' })
    })
    expect(shown()).toEqual({ question: true, help: true, chat: true })
    expect(await back()).toBe(true)
    expect(shown()).toEqual({ question: false, help: true, chat: true })
    expect(await back()).toBe(true)
    expect(shown()).toEqual({ question: false, help: false, chat: true })
    expect(await back()).toBe(true)
    expect(shown()).toEqual({ question: false, help: false, chat: false })
    expect(await back()).toBe(false)
  })

  it('goes on from the first card to the scene', async () => {
    localStorage.clear()
    await open()
    expect(screen.queryByRole('dialog', { name: 'Start your companion' })).not.toBeNull()
    expect(await back()).toBe(true)
    expect(screen.queryByRole('dialog', { name: 'Start your companion' })).toBeNull()
    expect(await back()).toBe(false)
  })

  it('returns from an exhibit to its room', async () => {
    await open('/?env=museum-1980s')
    await press('Exhibits')
    expect(screen.queryByRole('button', { name: 'Room' })).not.toBeNull()
    expect(await back()).toBe(true)
    expect(screen.queryByRole('button', { name: 'Exhibits' })).not.toBeNull()
    expect(await back()).toBe(false)
  })

  it('refuses a question about the microphone, as its own button does', async () => {
    vi.stubGlobal('SpeechRecognition', class {})
    await open()
    await press('Tap to listen')
    expect(screen.queryByRole('alertdialog', { name: /^Send your voice to/ })).not.toBeNull()
    expect(await back()).toBe(true)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(AppConfigState.get().microphone).toBe(false)
    expect(await back()).toBe(false)
  })
})
