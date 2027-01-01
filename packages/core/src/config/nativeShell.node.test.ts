import { afterEach, describe, expect, it, vi } from 'vitest'
import { isAndroidShell, isDesktopShell, isMacShell, isNativeShell } from './nativeShell'

describe('isNativeShell', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is false when there is no window', () => {
    expect(isNativeShell()).toBe(false)
  })

  it('is false in a plain browser tab', () => {
    vi.stubGlobal('window', {})
    expect(isNativeShell()).toBe(false)
  })

  it('is true inside a Capacitor app', () => {
    vi.stubGlobal('window', { Capacitor: { isNativePlatform: () => true } })
    expect(isNativeShell()).toBe(true)
  })

  it('is false when Capacitor reports a web platform', () => {
    vi.stubGlobal('window', { Capacitor: { isNativePlatform: () => false } })
    expect(isNativeShell()).toBe(false)
  })

  it('is true inside the Tauri desktop app', () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} })
    expect(isNativeShell()).toBe(true)
  })
})

describe('isDesktopShell', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is true inside the Tauri desktop app only', () => {
    expect(isDesktopShell()).toBe(false)
    vi.stubGlobal('window', { Capacitor: { isNativePlatform: () => true } })
    expect(isDesktopShell()).toBe(false)
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} })
    expect(isDesktopShell()).toBe(true)
  })
})

describe('isAndroidShell and isMacShell', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)'
  const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0'
  const phone = (platform: string) => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => platform } })

  it.each([
    ['no window', undefined, mac, false, false],
    ['Safari on a Mac', {}, mac, false, false],
    ['the macOS app', { __TAURI_INTERNALS__: {} }, mac, false, true],
    ['the Windows app', { __TAURI_INTERNALS__: {} }, windows, false, false],
    ['a web-only bridge', { Capacitor: { getPlatform: (): string => 'android', isNativePlatform: () => false } }, mac, false, false],
    ['a platform name alone', { Capacitor: { getPlatform: (): string => 'android' } }, mac, false, false],
    ['the Android app', phone('android'), 'Mozilla/5.0 (Linux; Android 16)', true, false],
    ['the iPad app, which calls itself a Mac', phone('ios'), mac, false, false]
  ])('%s', (_where, window, userAgent, android, macOS) => {
    vi.stubGlobal('window', window)
    vi.stubGlobal('navigator', { userAgent })
    expect([isAndroidShell(), isMacShell()]).toEqual([android, macOS])
  })
})
