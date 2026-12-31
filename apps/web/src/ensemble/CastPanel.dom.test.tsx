import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { castFor } from '@ci-avatar/core'

import { CastPanel } from './CastPanel'

vi.mock('../../../../packages/core/src/components/scene/avatar/AvatarModel', () => ({ AvatarModel: () => null }))

type Shell = Window & { Capacitor?: unknown; __TAURI_INTERNALS__?: unknown }

const start = vi.fn()

/** Live cast on a page that has no model for it, opened. */
function open({ loading = false } = {}) {
  render(<CastPanel id="kitchen" cast={castFor('kitchen')!} loading={loading} start={start} leave={() => {}} room={false} />)
  fireEvent.click(screen.getByRole('button', { name: 'Live cast' }))
  return screen.getByRole('region', { name: 'Live cast' })
}

beforeEach(() => {
  start.mockClear()
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
})

afterEach(() => {
  delete (window as Shell).Capacitor
  delete (window as Shell).__TAURI_INTERNALS__
  vi.unstubAllGlobals()
})

describe('Live cast without a model', () => {
  it('says on a website which one to choose', () => {
    expect(open().textContent).toContain('In Settings, choose On-device (WebLLM) and restart')
  })

  it.each([
    ['phone', () => ((window as Shell).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' })],
    ['desktop', () => ((window as Shell).__TAURI_INTERNALS__ = {})]
  ])('offers in the %s app only the scene that needs none, since its Settings have no such choice', (_app, enter) => {
    enter()
    const card = open()
    expect(card.textContent).not.toMatch(/model|WebLLM|Settings|studio/)
    fireEvent.click(screen.getByRole('button', { name: 'Watch the handoff' }))
    expect(start).toHaveBeenCalledWith('handoff')
  })

  it('does not say in an app that a model is loading', () => {
    ;(window as Shell).__TAURI_INTERNALS__ = {}
    expect(open({ loading: true }).textContent).not.toMatch(/model/)
  })
})
