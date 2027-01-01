import { chromium } from 'playwright'
import { rendererStandby } from './call-standby.mjs'

// A separate, single-use host page fits the photo while Pocket loads.
// A detector that has ever seen a private JPEG never returns to standby.
export function guestPool(assets, enabled) {
  const create = (fail) => async (_actor, _send, signal) => {
    signal.throwIfAborted()
    const browser = await chromium.launch({ handleSIGTERM: false, args: ['--disable-background-networking'] })
    const close = () => void browser.close().catch(() => {})
    try {
      signal.throwIfAborted()
      signal.addEventListener('abort', close, { once: true })
      browser.once('disconnected', () => {
        if (!signal.aborted) fail()
      })
      const page = await browser.newPage({ serviceWorkers: 'block' })
      page.once('crash', fail)
      await page.route('**/*', (route) => {
        const r = route.request()
        const { origin, pathname } = new URL(r.url())
        if (
          origin === assets &&
          r.method() === 'GET' &&
          (pathname === '/host-renderer.html' || /^\/assets\/(?:presenter|studio-v1)\//.test(pathname))
        )
          return route.continue()
        return route.abort()
      })
      await page.goto(assets + '/host-renderer.html?guest')
      await page.evaluate(() => window.guest.open())
      return {
        close,
        startCapture() {
          signal.throwIfAborted()
        },
        fit: (photo, reduced) =>
          page.evaluate(([jpeg, still]) => window.guest.fit(jpeg, still), [photo, reduced]),
        draw: (shape) => page.evaluate((value) => window.guest.draw(value), shape),
      }
    } catch (error) {
      close()
      throw error
    }
  }
  const pool = rendererStandby(create, enabled, ['guest'], { depth: 2 })
  return {
    warm: pool.warm,
    close: pool.close,
    start(profile, send, lifetime) {
      return guestTrack(
        async (signal, stop) => {
          const rig = await pool.create(stop)('guest', undefined, signal)
          signal.throwIfAborted()
          await rig.fit(profile.photo, profile.reducedMotion)
          return rig
        },
        send,
        lifetime
      )
    },
  }
}

const rest = { open: 0, round: 0, wide: 0 }
const vowels = {
  aa: 0.95,
  E: 0.6,
  I: 0.42,
  U: 0.4,
  O: 0.75,
  CH: 0.24,
  RR: 0.35,
  FF: 0.1,
  DD: 0.22,
  TH: 0.24,
  kk: 0.37,
  nn: 0.18,
  SS: 0.14,
}
export function articulation({ pcm, timings }) {
  const audio = Buffer.from(pcm, 'base64')
  const { visemes = [], vtimes = [], vdurations = [] } = timings || {}
  function shape(t) {
    const i = vtimes.findLastIndex((start) => start <= t)
    if (i < 0 || t >= vtimes[i] + vdurations[i]) return
    return visemes[i]
  }
  return (ms) => {
    const cue = shape(ms)
    if (cue === 'sil' || cue === 'PP') return rest
    let sum = 0,
      n = 0
    const sample = Math.round(ms * 24)
    for (let j = Math.max(0, sample - 288); j < sample + 288 && 2 * j + 1 < audio.length; j += 3) {
      sum += (audio.readInt16LE(2 * j) / 32768) ** 2
      n++
    }
    const gain = Math.min(1, Math.sqrt(sum / Math.max(1, n)) * 10)
    const openness = (key) => (key === 'PP' || key === 'sil' ? 0 : (vowels[key] ?? 0.48))
    const target = 0.6 * openness(cue) + 0.2 * (openness(shape(ms - 26)) + openness(shape(ms + 26)))
    return {
      open: target * (cue ? 0.5 + 0.5 * gain : gain),
      round: cue === 'U' || cue === 'O' ? 0.85 : cue === 'CH' ? 0.5 : 0,
      wide: cue === 'I' || cue === 'E' ? 0.7 : 0,
    }
  }
}

// Keep a short lookahead on the same 24 kHz sample clock as speech. An
// in-progress reply finishes on this rig, even if Pocket becomes ready.
export function guestTrack(open, send, lifetime) {
  const controller = new AbortController()
  const signal = AbortSignal.any([controller.signal, lifetime])
  let timer, rig
  let lines = []
  function stop() {
    clearTimeout(timer)
    lifetime.removeEventListener('abort', stop)
    rig = undefined
    lines = []
    controller.abort()
  }
  lifetime.addEventListener('abort', stop, { once: true })
  const speaking = () => !signal.aborted && lines.some((l) => !l.turn.aborted && l.end > Date.now())
  async function paint() {
    if (signal.aborted) return
    try {
      const now = Date.now()
      const at = now + 16
      lines = lines.filter((l) => !l.turn.aborted && l.end > now)
      const line = lines.find((l) => l.start <= at && l.end > at)
      const jpeg = await rig.draw(line ? { ...line.shape(at - line.start), speaking: true } : rest)
      if (signal.aborted) return
      if (line) {
        if (!line.turn.aborted) send(jpeg, line.id, line.offset + Math.floor((at - line.start) * 24), 'mesh')
      } else if (!speaking()) send(jpeg, undefined, undefined, 'mesh')
      timer = setTimeout(paint, Math.max(1, 40 - (Date.now() - now))).unref()
    } catch {
      stop()
    }
  }
  // Let a resumed, already-fitted browser win before spending a spare.
  timer = setTimeout(async () => {
    try {
      const page = await open(signal, stop)
      if (signal.aborted) return
      rig = page
      await paint()
    } catch {
      stop()
    }
  }, 32).unref()
  return {
    speaking,
    pocket() {
      if (speaking()) return false
      if (!signal.aborted) stop()
      return true
    },
    speak(clip, { id, offset }, turn) {
      if (signal.aborted || turn.aborted) return
      if (!offset) lines = []
      const start = Math.max(Date.now(), lines.at(-1)?.end ?? 0)
      lines.push({
        turn,
        id,
        offset,
        start,
        end: start + Buffer.byteLength(clip.pcm, 'base64') / 48,
        shape: articulation(clip),
      })
    },
  }
}
