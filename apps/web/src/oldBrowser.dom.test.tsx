import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { act } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../packages/core/src/components/scene/avatar/AvatarModel', () => ({ AvatarModel: () => null }))
vi.mock('./App', () => ({ App: () => <p>The scene</p> }))

const html = readFileSync(join(import.meta.dirname, '../index.html'), 'utf8')
const script = html.match(/<script id="old-browser">([^]*?)<\/script>/)?.[1] ?? ''
const start = html.match(/<div id="root">[^]*?\n {4}<\/div>/)![0]

/** Android's own web view: the UA string has "wv" in it, and the version of the web view after "Chrome". */
const webView = (version: number) =>
  `Mozilla/5.0 (Linux; Android 11; Pixel 4a Build/RQ3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/${version}.0.4103.106 Mobile Safari/537.36`
const safari =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 15_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.3 Mobile/15E148 Safari/604.1'

/** Opens the start page in a browser, and then lets the app start, as far as it can. */
async function open(userAgent: string, hasOwn?: unknown, protocol = 'https:', hostname = 'localhost') {
  document.body.innerHTML = start
  runInNewContext(script, { document, location: { protocol, hostname }, navigator: { userAgent }, Object: { hasOwn } })
  await act(async () => void (await import('./main')))
  return document.body
}

// The first test loads the whole app, which can take long on a busy machine.
vi.setConfig({ testTimeout: 60_000 })

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
})

describe('A browser that is too old for the app', () => {
  it('says in the Android app which part of the phone to update', async () => {
    const page = await open(webView(83))
    expect(page.textContent).toContain('Companion Avatar needs Android System WebView 108 or later.')
    expect(page.textContent).toContain('This device has version 83.')
    expect(page.textContent).toContain('Open Google Play and update Android System WebView and Google Chrome.')
    expect(page.textContent).not.toContain('Opening your studio')
    expect(page.textContent).not.toContain('The scene')
  })

  it('asks in the Android app for the first web view that knows the whole layout', async () => {
    const page = await open(webView(107), Object.hasOwn)
    expect(page.textContent).toContain('Companion Avatar needs Android System WebView 108 or later.')
    expect(page.textContent).toContain('This device has version 107.')
    expect(page.textContent).not.toContain('The scene')
  })

  it('names the version that the website needs in the web view of another app', async () => {
    const page = await open(webView(83), undefined, 'https:', 'opencompanion.org')
    expect(page.textContent).toContain('Companion Avatar needs Android System WebView 93 or later.')
    expect(page.textContent).not.toContain('The scene')
  })

  it('says it anywhere else too', async () => {
    const page = await open(safari)
    expect(page.textContent).toContain('Update the browser, or the system of this device, and try again.')
    expect(page.textContent).not.toContain('WebView')
    expect(page.textContent).not.toContain('The scene')
    // One line under the other: index.css makes a row of what is in #root.
    expect(page.querySelector<HTMLElement>('#root')!.style.display).toBe('block')
    // The iPhone app covers the page until it finds this (StudioStartup in SceneDelegate.swift).
    expect(page.querySelector('#root .app-container')).not.toBeNull()
  })

  it.each(['capacitor:', 'tauri:'])('says in the iPhone, Mac and Linux apps to update the system: %s', async (protocol) => {
    const page = await open(safari, undefined, protocol)
    expect(page.textContent).toContain('Update the system of this device in its settings.')
    expect(page.textContent).not.toContain('browser')
    expect(page.querySelector('#root .app-container')).not.toBeNull()
  })

  it.each([
    ['the Android app from 108 on', webView(108), 'localhost'],
    ['the website in the web view of another app from 93 on', webView(93), 'opencompanion.org'],
    ['a new Safari', safari, 'opencompanion.org']
  ])('leaves every other browser alone: %s', async (_, userAgent, hostname) => {
    const page = await open(userAgent, Object.hasOwn, 'https:', hostname)
    expect(page.textContent).toContain('The scene')
    expect(page.textContent).not.toContain('Update')
  })

  it('is asked before the app starts, in a script that old browsers can read', () => {
    expect(script).toContain('Object.hasOwn')
    expect(html.indexOf('<script id="old-browser">')).toBeLessThan(html.indexOf('<script type="module"'))
    expect(script).not.toMatch(/=>|`|\?\.|\?\?|\b(?:const|let|class|async) /)
    // The styles too: Chrome learned these after the oldest web view that Android 7 came with.
    expect(script).not.toMatch(/inset|grid|\b(?:min|max|clamp)\(|var\(|env\(/)
  })
})
