// A phone build fetches some files on first use. Nothing may be requested before this.
import './lib/phoneDownloads'
// Begin the opt-in local portrait read before initializing the framework and services.
import { portraitStartup } from './studio/portrait/device'
import { StrictMode, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import {
  DownloadNotice,
  LLMSettingsState,
  PageBoundary,
  STTSettingsState,
  TTSSettingsState,
  ThemeProvider,
  keepPageVisible,
  loadRuntimeConfig,
  onBack,
  hostedJune,
  prepareJuneNotice,
  visitSettings,
  xrDiagnostics
} from '@ci-avatar/core'

// Self-hosted Manrope (offline/CSP-safe for the appliance container). Montserrat
// was the pre-v0.3.0 canon font; Manrope's canon weights are 400/500/600/700 (no 200).
import '@fontsource/manrope/400.css'
import '@fontsource/manrope/500.css'
import '@fontsource/manrope/600.css'
import '@fontsource/manrope/700.css'
// Canonical CI design tokens first, then app-specific overrides.
import '@ci-avatar/core/styles/globals.css'
import './styles/index.css'
import './styles/scrollbar.css'

import { App } from './App'
import { hasDownloads } from '@ci-avatar/core/services/downloads'
import { installAndroidTourLayers } from './lib/androidTourLayers'
import { registerServiceWorker } from './lib/registerServiceWorker'
import { initTelemetry } from './lib/telemetry'

// Room labels, evidence and questions must never be captured by reporting SDKs.
const mini = new URLSearchParams(location.search).get('mini') === 'neural'
const reviewingVisits = new URLSearchParams(location.search).has('visits') || location.hash.startsWith('#spatial?')

// Fixed-code reporting takes precedence. Events require local opt-in and operator permission.
if (!mini && !reviewingVisits) xrDiagnostics?.start()

// Legacy SDK. No-op unless VITE_SENTRY_DSN was baked in at build time AND the BFF confirms
// reporting is permitted. Deliberately not awaited: reporting must never delay
// first render — and with no DSN this call, and the whole Sentry SDK, are gone
// from the bundle at build time.
if (!mini && !reviewingVisits) void initTelemetry()

// Installable as an app, with an offline page. Production builds only; see
// src/lib/registerServiceWorker.ts and public/sw.js. It catches its own errors, so the
// registration can no longer be what stops the app from starting.
registerServiceWorker()

/** A page of its own, opened from the app. Android's Back returns from it to the scene. */
const beside = (page: ReactElement) => {
  if (history.length > 1) onBack(() => history.back())
  return page
}

/**
 * Resolve runtime config (from a container-generated /config.json) before the
 * first render so the agent sees the correct LLM URL/model immediately. The
 * loader never rejects, so a missing config.json just falls back to defaults.
 */
async function page(): Promise<ReactElement> {
  if (mini) {
    document.title = 'Neural window · Companion Avatar'
    const { NeuralWindow } = await import('./neural/NeuralWindow')
    return <NeuralWindow />
  }
  const presenter = new URLSearchParams(location.search).get('presenter')
  if (presenter && document.querySelector('meta[name="avatar-live-presenter"]')) {
    const { Presenter } = await import('./presenter/Presenter')
    return <Presenter actor={presenter} />
  }
  if (reviewingVisits) {
    const { RoomVisits } = await import('@ci-avatar/core/components/memory')
    return <ThemeProvider defaultTheme="dark" storageKey="vite-ui-theme"><RoomVisits /></ThemeProvider>
  }
  if (new URLSearchParams(location.search).get('roomReplay') === '1') {
    const { AvatarReplay } = await import('./room-replay/AvatarReplay')
    return beside(<AvatarReplay />)
  }
  if (new URLSearchParams(location.search).has('duet')) {
    const { Duet } = await import('./duet/Duet')
    return beside(<Duet />)
  }
  if (new URLSearchParams(location.search).has('walk')) {
    const { Walk } = await import('./walk/Walk')
    return <Walk />
  }
  const liveStories = document.querySelector('meta[name="avatar-live-stories"]')
  if (liveStories && new URLSearchParams(location.search).has('story')) {
    const { LiveStories } = await import('./live/LiveStories')
    return <LiveStories />
  }
  const [runtime] = await Promise.all([loadRuntimeConfig(), portraitStartup])
  const visit = visitSettings(runtime)
  LLMSettingsState.set(visit.llm)
  TTSSettingsState.set(visit.tts)
  STTSettingsState.set(visit.stt)
  if (hostedJune() === 'live') void prepareJuneNotice()
  // Back after sign-out must not restore the previous account's conversation from the page cache.
  if (hostedJune() !== 'outside') {
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) location.reload()
    })
    // A different account can sign in from another tab. Drop the old visit instead of reusing its chat.
    if (hostedJune() === 'live' && typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('june-auth')
      channel.onmessage = (event) => {
        if (event.data === 'changed') location.replace('/live')
      }
      window.addEventListener('pagehide', () => channel.close(), { once: true })
    }
  }

  return (
    <StrictMode>
      <ThemeProvider defaultTheme="dark" storageKey="vite-ui-theme">
        <App />
      </ThemeProvider>
    </StrictMode>
  )
}

// React waits for the page, and what goes wrong on the way to it comes out in the boundary as well.
installAndroidTourLayers()
const root = document.getElementById('root')!
// In a browser that is too old, index.html has already said there what to update.
if (!root.querySelector('.app-container')) {
  keepPageVisible(root)
  createRoot(root).render(
    <>
      <PageBoundary>{page()}</PageBoundary>
      {hasDownloads() && <DownloadNotice />}
    </>
  )
}
