import { chromium } from 'playwright'

// One ephemeral browser per caller. The existing model runtimes run against
// the machine's WebGL/WebGPU stack with no access to the phone's browser.
export function privateRenderer(assets, onFailure) {
  const url = new URL(assets)
  if (url.origin !== assets || url.protocol !== 'http:' || url.hostname !== '127.0.0.1')
    throw Error('Expected loopback assets')
  return async (name, sendPortrait, signal) => {
    signal.throwIfAborted()
    const browser = await chromium.launch({
      args: [
        '--disable-background-networking',
        '--enable-unsafe-webgpu',
        ...(process.platform === 'linux'
          ? [
              '--enable-features=Vulkan',
              '--use-angle=vulkan',
              '--disable-vulkan-surface',
              '--ignore-gpu-blocklist',
            ]
          : []),
      ],
    })
    let disposed = false
    let current
    let seq = 0
    let playingUntil = 0
    const fail = () => {
      if (!disposed && !signal.aborted) onFailure()
    }
    const close = () => {
      if (disposed) return
      disposed = true
      signal.removeEventListener('abort', close)
      current = undefined
      void browser.close().catch(() => {})
    }
    try {
      signal.throwIfAborted()
      signal.addEventListener('abort', close, { once: true })
      browser.once('disconnected', fail)
      const page = await browser.newPage({
        viewport: { width: 384, height: 384 },
        serviceWorkers: 'block',
      })
      page.once('crash', fail)
      await page.route('**/*', (route) => {
        const request = route.request()
        const { origin, pathname } = new URL(request.url())
        if (
          origin === assets &&
          request.method() === 'GET' &&
          (pathname === '/host-renderer.html' || /^\/(assets|pocket)\//.test(pathname))
        )
          return route.continue()
        return route.abort()
      })
      await page.exposeFunction('rendererFailed', fail)
      await page.exposeFunction('deliverAudio', (id, audio) => {
        if (current?.id !== id || current.signal.aborted) return
        playingUntil = performance.now() + Buffer.byteLength(audio, 'base64') / 48
        current.sendAudio(audio)
      })
      await page.goto(assets + '/host-renderer.html')
      await page.evaluate((actor) => window.studio.open(actor), name)
      const cdp = await page.context().newCDPSession(page)
      // Capture the compositor, including the GPU worker's offscreen canvas
      // and visible attribution. A slow phone never queues old frames here.
      let previous = -Infinity
      cdp.on('Page.screencastFrame', ({ sessionId, data }) => {
        void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
        const now = performance.now()
        if (!disposed && now - previous >= (now < playingUntil ? 28 : 185)) {
          previous = now
          sendPortrait(data)
        }
      })
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 84, everyNthFrame: 2 })
      return {
        close,
        async transcribe(pcm, turn) {
          turn.throwIfAborted()
          const text = await page.evaluate((data) => window.studio.listen(data), pcm.toString('base64'))
          turn.throwIfAborted()
          return text
        },
        async speak(text, sendAudio, turn) {
          turn.throwIfAborted()
          const id = ++seq
          current = { id, sendAudio, signal: turn }
          // Keep the last phrase interruptible after its audio has been
          // delivered. A turn contains at most six short phrases.
          turn.addEventListener(
            'abort',
            () => {
              if (id !== seq) return
              playingUntil = 0
              void page.evaluate((token) => window.studio.stop(token), id).catch(() => {})
            },
            { once: true }
          )
          try {
            await page.evaluate((line) => window.studio.speak(line), { id, text })
            turn.throwIfAborted()
          } finally {
            if (current?.id === id) current = undefined
          }
        },
      }
    } catch (error) {
      close()
      throw error
    }
  }
}
