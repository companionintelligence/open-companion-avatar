import { afterEach, describe, expect, it, vi } from 'vitest'

import { detectWebGL2 } from '../../../platform/capabilities'
import { detectCapabilities, getPortraitDetail, getRenderQuality } from './RendererConfig'

// iPadOS 13+ sends a Mac user agent in Safari and in WKWebView by default.
const MAC_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)'
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
const ANDROID_TABLET_UA =
  'Mozilla/5.0 (Linux; Android 15; SM-X900) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const ANDROID_XR_UA =
  'Mozilla/5.0 (Linux; Android 14; Android XR SDK built for arm64 Build/UP1A.231005.007.A1; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.7204.63 Safari/537.36'
const IPAD_UA =
  'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
const QUEST_UA =
  'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/35.0 Chrome/126.0.0.0 VR Safari/537.36'

/** A WebGL2 context that reports a real GPU, so the tier is decided by the device class alone. */
const gpuContext = {
  MAX_TEXTURE_SIZE: 0x0d33,
  getParameter: () => 16384,
  getExtension: () => null
}

/** The globals detectCapabilities reads, as one device would report them. */
const asDevice = (userAgent: string, maxTouchPoints: number | undefined, innerWidth: number, webXR = false) => {
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints, ...(webXR ? { xr: {} } : {}) })
  vi.stubGlobal('window', { innerWidth, devicePixelRatio: 2 })
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => gpuContext }) })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('device tier', () => {
  it('shares the initial graphics probe and checks again on the next mount', async () => {
    asDevice(ANDROID_XR_UA, 0, 1024)
    const make = vi.spyOn(document, 'createElement')
    expect(detectWebGL2()).toBe(true)
    expect(detectCapabilities().maxTextureSize).toBe(16384)
    expect(make).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    expect(detectWebGL2()).toBe(true)
    expect(make).toHaveBeenCalledTimes(2)
    make.mockRestore()
  })


  it.each([
    ['11-inch iPad, landscape', 1194],
    ['iPad mini, portrait, narrower than the tablet width test', 744],
    ['iPad in a narrow Split View', 375]
  ])('classes an iPad that reports a Mac as a tablet: %s', async (_label, width) => {
    asDevice(MAC_UA, 5, width)
    const capabilities = await detectCapabilities()
    expect(capabilities).toMatchObject({ isTablet: true, isDesktop: false })

    const quality = getRenderQuality(capabilities)
    expect(quality.shadowMapSize).toBe(1024)
    expect(quality.useSSAO).toBe(false)
  })

  // Its unfiltered 1024 shadow map draws a figure shading itself as square patches on the face and clothes.
  it.each([
    ['an iPad that browses as a Mac, as the app does', MAC_UA],
    ['an iPad that says so', IPAD_UA]
  ])('keeps shadows on %s, but the avatar does not shade itself', async (_label, userAgent) => {
    asDevice(userAgent, 5, 1032)
    const quality = getRenderQuality(await detectCapabilities())
    expect(quality).toMatchObject({ useShadows: true, avatarSelfShadows: false })
  })

  it('does not let an avatar shade itself on an iPhone either, should shadows be on there', async () => {
    asDevice(IPHONE_UA, 5, 390)
    expect(getRenderQuality(await detectCapabilities())).toMatchObject({ useShadows: false, avatarSelfShadows: false })
  })

  it.each([
    ['a desktop', MAC_UA, 0, false],
    ['an Android tablet', ANDROID_TABLET_UA, 5, false],
    ['a Quest', QUEST_UA, 0, true],
    ['Vision Pro, which reads like an iPad but has WebXR', MAC_UA, 5, true]
  ])('leaves %s shading its avatar as before', async (_label, userAgent, touchPoints, webXR) => {
    asDevice(userAgent, touchPoints, 1280, webXR)
    expect(getRenderQuality(await detectCapabilities()).avatarSelfShadows).toBe(true)
  })

  it.each([
    ['a Mac with no touch screen', 0],
    ['a Mac with a single touch point', 1],
    ['a browser that does not report touch points', undefined]
  ])('keeps %s a desktop at high quality', async (_label, touchPoints) => {
    asDevice(MAC_UA, touchPoints, 1440)
    const capabilities = await detectCapabilities()
    expect(capabilities).toMatchObject({ isMobile: false, isTablet: false, isDesktop: true })
    expect(getRenderQuality(capabilities).shadowMapSize).toBe(2048)
  })

  it('keeps an iPhone on the low tier', async () => {
    asDevice(IPHONE_UA, 5, 393)
    const capabilities = await detectCapabilities()
    expect(capabilities).toMatchObject({ isMobile: true, isTablet: false, isDesktop: false })
    expect(getRenderQuality(capabilities).shadowMapSize).toBe(512)
  })

  // 1 / (2 tan 25°) = 1.07: the share of a metre that the 50 degree camera sees from 1 m away.
  it.each([
    ['a phone', IPHONE_UA, 5, 393, 852 * 1.5],
    ['a tablet', ANDROID_TABLET_UA, 5, 1280, 1366 * 1.5],
    ['a desktop with a 4K screen', MAC_UA, 0, 1920, 2160]
  ])('gives %s as much picture detail as its screen can show', async (_label, userAgent, touchPoints, width, screenPixels) => {
    asDevice(userAgent, touchPoints, width)
    const { avatarPixelsPerMetre } = getRenderQuality(await detectCapabilities())
    expect(avatarPixelsPerMetre / (screenPixels * 1.0723)).toBeGreaterThan(0.99)
    expect(avatarPixelsPerMetre / (screenPixels * 1.0723)).toBeLessThan(1.1)
  })

  // The scene has no canvas before the answer, and a WebGPU adapter can take the browser a while to find.
  it('answers at once and does not look for a WebGPU adapter', () => {
    asDevice(MAC_UA, 0, 1440)
    const requestAdapter = vi.fn()
    vi.stubGlobal('navigator', { ...navigator, gpu: { requestAdapter } })
    expect(detectCapabilities()).toMatchObject({ isDesktop: true, hasWebGL2: true })
    expect(requestAdapter).not.toHaveBeenCalled()
  })

  it('keeps an Android tablet on the tablet tier', async () => {
    asDevice(ANDROID_TABLET_UA, 5, 1280)
    const capabilities = await detectCapabilities()
    expect(capabilities).toMatchObject({ isTablet: true, isDesktop: false })
    expect(getRenderQuality(capabilities).shadowMapSize).toBe(1024)
  })

  it('opens the wide Android XR WebView at native panel resolution without shadow passes', () => {
    asDevice(ANDROID_XR_UA, 0, 1024)
    const device = detectCapabilities()
    expect(device).toMatchObject({ isAndroidXR: true, isDesktop: false, isTablet: false, isSoftwareRenderer: false })
    expect(getRenderQuality(device)).toMatchObject({ pixelRatio: 1, useShadows: false, antialiasing: false })
    expect(getRenderQuality(device, 'high')).toMatchObject({ pixelRatio: 2, useShadows: true })
  })
})

describe('mounted neural portrait detail', () => {
  it.each([
    ['iPhone', IPHONE_UA, 5, false, 0.35],
    ['iPad', MAC_UA, 5, false, 0.6],
    ['Android tablet', ANDROID_TABLET_UA, 5, false, 0.6],
    ['Quest in XR', QUEST_UA, 0, true, 0.6],
    ['desktop', MAC_UA, 0, false, 1]
  ] as const)('uses the existing %s tier and caps stereo rendering', (_name, agent, touches, immersive, expected) => {
    asDevice(agent, touches, 1194, immersive)
    const { drawnDetail } = getRenderQuality(detectCapabilities())
    expect(getPortraitDetail(drawnDetail, immersive)).toBe(expected)
  })

  it('uses touch input only when a standalone stage has no device tier', () => {
    expect(getPortraitDetail(undefined, false)).toBe(1)
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
    expect(getPortraitDetail(undefined, false)).toBe(0.6)
    expect(getPortraitDetail(1, false)).toBe(1)
    expect(getPortraitDetail(0.15, true)).toBe(0.15)
  })
})
