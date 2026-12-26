import type { DioramaId } from '../environmentTypes'
import { duration, impactTime, stories } from './stories'

export const cycle = duration
export const sampleRate = 24000

/** Local sound effects. Shape separate bands of noise for air, surf and rumble.
 * A second pass adds short, irregular impacts for sparks, drops and ice cracks. */
export function renderFoley(id: DioramaId) {
  const { take, pass, install, cast } = stories[id]
  const samples = new Float32Array(sampleRate * cycle)
  let seed = 704
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const gate = id === 'cinder-gate'
  const water = id === 'tidewatch'
  const storm = id === 'storm-orchard'
  const ferry = id === 'star-ferry'
  let rumble = 0
  let low = 0
  let mid = 0
  let high = 0
  const gust = (x: number) => Math.exp(-x * x)
  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate - install
    const n = random() * 2 - 1
    low += (n - low) * 0.033
    mid += (n - mid) * 0.12
    high += (n - high) * 0.49
    const wind = mid - low
    const spray = high - mid
    if (storm) {
      rumble += (n - rumble) * .012
      const thunder = gust((t - 2.36) / .28) + .55 * gust((t - 3.27) / .76)
      samples[i] = spray * (.056 + .024 * Math.sin(t)) + low * .12 + rumble * thunder * 1.47
    } else if (ferry) {
      const pass = gust((t - 4.67) / .77)
      const tear = gust((t - 1.82) / .37)
      samples[i] = low * (.081 + .75 * pass + .35 * tear) + wind * (.22 * pass + .3 * tear)
    } else if (gate) {
      const surge = gust((t - 1.9) / 0.66) + 0.6 * gust((t - 8.28) / 0.52) + 0.4 * gust((t - 4.8) / 0.87)
      samples[i] = (low * 0.84 + wind * 0.28 + spray * 0.06) * surge + low * 0.19 * gust((t - 4.5) / 3)
    } else if (water) {
      const spout = gust((t - 1.72) / 0.48) + 0.33 * gust((t - 0.71) / 0.26)
      const wash = gust((t - 3.62) / 1.53)
      samples[i] = low * (0.53 * spout + 0.24 * wash) + (wind * 0.21 + spray * 0.11) * (spout + wash + 0.14)
    } else {
      samples[i] = low * 0.7 * gust((t - impactTime) / 0.31) + (low * 0.16 + wind * 0.11) * (0.17 + gust((t - 3.5) / 2.3))
    }
  }
  for (let i = 0; i < (gate ? 156 : water ? 230 : storm || ferry ? 0 : 36); i++) {
    const start = gate ? 0.42 + random() * 6.9 : water ? 1.47 + random() * 3.4 : 0.67 + random() * 4.5
    const at = Math.floor((install + start) * sampleRate)
    const decay = gate ? 0.007 : water ? 0.012 : 0.08 + random() * 0.18
    const frequency = 2 * Math.PI * (water ? 390 + random() * 1630 : 730 + random() * 3180)
    const level = (0.25 + random() * 0.75) * (gate ? 0.14 : 0.081)
    for (let j = 0; j < decay * sampleRate * 6; j++) {
      const t = j / sampleRate
      const sound = gate ? random() * 2 - 1 : water ? Math.sin(frequency * t * (1 + 8 * t))
        : Math.sin(frequency * t) + 0.41 * Math.sin(frequency * t * 1.419) + (random() - 0.5) * Math.exp(-t * 144)
      samples[at + j] += sound * Math.min(1, t * 1500) * Math.exp(-t / decay) * level
    }
  }
  // A soft scuff and a resonant thump per step. Space them along each
  // walking leg, leaving the listening and waiting poses silent.
  function tap(at: number, level: number, hz: number, decay = 0.044) {
    const start = Math.floor(at * sampleRate)
    let texture = 0
    for (let j = 0; j < decay * 7 * sampleRate && start + j < samples.length; j++) {
      const t = j / sampleRate
      texture += (random() * 2 - 1 - texture) * 0.32
      const body = Math.sin(2 * Math.PI * hz * t * (1 - Math.min(0.2, 2.3 * t)))
      samples[start + j] += (texture + body * 0.54) * level * Math.exp(-t / decay) * Math.min(1, t * 600)
    }
  }
  for (const { route } of cast) {
    for (let i = 1; i < route.length; i++) {
      const [arrive, , x, z] = route[i]
      const [, leave, px, pz] = route[i - 1]
      const steps = Math.max(1, Math.round(Math.hypot(x - px, z - pz) / 0.54))
      for (let n = 0; n < steps; n++) {
        tap(leave + (arrive - leave) * (n + 0.66) / steps, 0.087, (water ? 127 : 83) + random() * 24)
      }
    }
  }
  tap(take, 0.133, 358)
  tap(pass, 0.097, 421)
  tap(install, 0.23, 205)
  tap(install + 0.044, 0.17, 715, 0.116)
  if (storm) {
    tap(install + 2.28, .4, 68, .265)
    tap(install + 2.35, .22, 51, .24)
    for (let i = 0; i < 73; i++) tap(.17 + random() * 21.47, .052, 1100 + random() * 1800, .018)
  } else if (ferry) {
    tap(install + 1.55, .3, 103, .23)
    tap(install + 4.25, .26, 74, .31)
  } else if (!gate && !water) {
    tap(install + impactTime, 0.31, 61, 0.22)
    for (let i = 0; i < 19; i++) tap(install + impactTime + random() * 0.79, 0.072, 1000 + random() * 3200)
  }
  for (let i = 0; i < samples.length; i++) {
    samples[i] *= Math.min(1, i / 2400, (samples.length - 1 - i) / 3400)
  }
  return samples
}

/** The timeline, not the sound card, is authoritative. Re-cue after a replay,
 * tab switch or long stall. Reuse the buffer on pause and resume. */
export function stageSound(id: DioramaId, context: AudioContext) {
  const buffer = context.createBuffer(1, sampleRate * cycle, sampleRate)
  buffer.copyToChannel(renderFoley(id), 0)
  const gain = context.createGain()
  gain.gain.value = 0
  gain.connect(context.destination)
  let source: AudioBufferSourceNode | undefined
  let offset = 0
  let lastVolume = 0
  const stop = () => {
    source?.stop()
    source?.disconnect()
    source = undefined
  }
  const visibility = () => { if (document.hidden) stop() }
  document.addEventListener('visibilitychange', visibility)
  return {
    sync(t: number, paused: boolean, quiet: boolean) {
      if (paused || context.state !== 'running') return stop()
      const now = context.currentTime
      if (!source || Math.abs(now - offset - t) > 0.24) {
        stop()
        source = context.createBufferSource()
        source.buffer = buffer
        source.loop = true
        source.connect(gain)
        source.start(now, t % cycle)
        offset = now - t
      }
      const volume = quiet ? 0.055 : 0.57
      if (lastVolume !== volume) {
        gain.gain.setTargetAtTime(volume, now, 0.045)
        lastVolume = volume
      }
    },
    dispose() {
      document.removeEventListener('visibilitychange', visibility)
      stop()
      gain.disconnect()
    }
  }
}
