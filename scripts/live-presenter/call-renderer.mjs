import { chromium } from 'playwright'

// CDP capture timestamps and performance.timeOrigin + performance.now()
// are both Unix milliseconds. Receipt time includes JPEG and pipe delays.
export class PortraitClock {
  previous = -Infinity
  floor = -Infinity
  pending = []
  begin({ id, offset }, start, length) {
    if (!offset) this.interrupt(start)
    this.pending.push({ id, offset, start, length })
  }
  interrupt(now) {
    this.pending.length = 0
    this.floor = now
    this.phrase = undefined
    this.previous = -Infinity
  }
  frame(time) {
    if (!Number.isFinite(time) || time < this.floor) return
    // Audio can be queued on the phone up to 200 ms before the next
    // animation starts. Preserve the tail of the current phrase.
    while (this.pending.length && time >= this.pending[0].start) {
      this.phrase = this.pending.shift()
      this.floor = this.phrase.start
      this.previous = -Infinity
    }
    const sample = Math.floor((time - this.floor) * 24)
    const talking = this.phrase && sample < this.phrase.length
    if (time - this.previous < (talking ? 28 : 185)) return
    this.previous = time
    if (!talking) return {}
    return { id: this.phrase.id, sample: this.phrase.offset + sample }
  }
}

export async function recognizeClip(pcm, turn, native, browser) {
  turn.throwIfAborted()
  if (native) {
    try {
      const text = await native(pcm, turn)
      turn.throwIfAborted()
      return text
    } catch {
      // Abort must not replay a discarded recording in the local backup.
      turn.throwIfAborted()
    }
  }
  const text = await browser()
  turn.throwIfAborted()
  return text
}

// One ephemeral browser per caller. The existing model runtimes run against
// the machine's WebGL/WebGPU stack with no access to the phone's browser.
export function privateRenderer(assets, onFailure, synthesize, motion, recognize) {
  const url = new URL(assets)
  if (url.origin !== assets || url.protocol !== 'http:' || url.hostname !== '127.0.0.1')
    throw Error('Expected loopback assets')
  return async (name, sendPortrait, signal, profile = {}) => {
    signal.throwIfAborted()
    // Mesa can dedicate a GPU to Pocket independently of the local LLM.
    // The choice is local to this child and never comes from the phone.
    const device = process.platform === 'linux' && name === 'mara' && process.env.CALL_MARA_DRI_PRIME
    const browser = await chromium.launch({
      ...(device && { env: { ...process.env, DRI_PRIME: device } }),
      // A persistent standby must not intercept the service manager's
      // termination signal and leave a gateway listening during a restart.
      handleSIGTERM: false,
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
    const clock = new PortraitClock()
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
      if (name === 'mara' && motion)
        await page.exposeFunction('predictMotion', (request) => motion(request, signal))
      await page.exposeFunction('rendererFailed', fail)
      await page.exposeFunction('deliverAudio', (id, start, synthesized) => {
        if (current?.id !== id || current.signal.aborted) return
        // With native speech, Chromium only signals the actual animation
        // start. Keep the exact PCM and timing pair on the Node side.
        const result = current.clip ?? synthesized
        clock.begin(current.position, start, Buffer.byteLength(result.pcm, 'base64') / 2)
        current.sendAudio(result.pcm, result.timings)
      })
      await page.goto(assets + '/host-renderer.html')
      await page.evaluate((options) => window.studio.open(options), {
        actor: name,
        native: Boolean(synthesize),
        ...(!sendPortrait && profile.guestStandby && { guestStandby: true }),
        ...(profile.photo ? { photo: profile.photo } : {}),
        ...(profile.body ? { body: true, reducedMotion: profile.reducedMotion } : {}),
      })
      const cdp = await page.context().newCDPSession(page)
      // Capture the compositor, including the GPU worker's offscreen canvas
      // and visible attribution. A slow phone never queues old frames here.
      async function startCapture(send, preferences = {}) {
        signal.throwIfAborted()
        if (!sendPortrait) {
          // Apply private input only after exclusive checkout, before the first capture.
          if (preferences.reducedMotion) await page.emulateMedia({ reducedMotion: 'reduce' })
          if (preferences.photo) await page.evaluate((jpeg) => window.studio.change(jpeg), preferences.photo)
          signal.throwIfAborted()
          await page.evaluate((show) => window.studio.appear(show), true)
        }
        signal.throwIfAborted()
        cdp.on('Page.screencastFrame', ({ sessionId, data, metadata }) => {
          void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
          if (disposed) return
          const stamp = clock.frame(metadata.timestamp === undefined ? Date.now() : metadata.timestamp * 1000)
          if (stamp) send(data, stamp.id, stamp.sample)
        })
        await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 84, everyNthFrame: 1 })
      }
      // Use Pocket's own sleep path. Chromium's page lifecycle alone
      // leaves the idle motion planner and offscreen canvas running.
      if (sendPortrait) await startCapture(sendPortrait)
      else await page.evaluate((show) => window.studio.appear(show), false)
      return {
        close,
        startCapture,
        prepare: synthesize && ((text, turn) => synthesize(name, text, turn)),
        transcribe(pcm, turn) {
          return recognizeClip(pcm, turn, recognize, () =>
            page.evaluate((data) => window.studio.listen(data), pcm.toString('base64'))
          )
        },
        async speak(text, sendAudio, turn, position, prepared) {
          turn.throwIfAborted()
          const clip = prepared ?? (await synthesize?.(name, text, turn))
          turn.throwIfAborted()
          const id = ++seq
          current = { id, sendAudio, signal: turn, clip, position }
          // Keep the last phrase interruptible after its audio has been
          // delivered. A turn contains at most six short phrases.
          turn.addEventListener(
            'abort',
            () => {
              if (id !== seq) return
              clock.interrupt(Date.now())
              void page.evaluate((token) => window.studio.stop(token), id).catch(() => {})
            },
            { once: true }
          )
          try {
            await page.evaluate((line) => window.studio.speak(line), {
              id,
              text,
              clip,
              gesture: position.gesture,
              style: position.style,
              reducedMotion: position.reducedMotion,
            })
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
