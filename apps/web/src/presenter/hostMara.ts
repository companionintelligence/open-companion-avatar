import type { LineTimings } from '@ci-avatar/core/components/duet'
import { enableMotion, type MotionRuntime } from './maraMotion'
import { cueSpeech } from './hostPlayback'
import { pocketSDK, type Face } from '../neural/pocket'

// Pocket Avatar 1.5.1 accepts a 24 kHz waveform on an absolute millisecond
// timeline. The host never needs to play sound or intercept browser audio.
interface Follower extends Face {
  live?: MotionRuntime
  change(options: { photo: Blob; made?: Blob; learnt?: (data: Blob) => void }): Promise<void>
  appear(visible: boolean, ms: number): Promise<void>
  follow(pcm: Float32Array, at: number): void
  followed(): void
  stats?: { cost: number; steps?: Record<string, number> }
}

type VoiceReply =
  | { voice: string }
  | { failed: string; job?: number }
  | { job: number; sound: Float32Array }
  | { job: number; end: true }

const voice = 'af_heart'

export type PhotoFit = { made: string } | { learn: true }
declare global {
  interface Window {
    deliverFit?: (base64: string) => Promise<void>
  }
}

const maxFit = 8 * 1024 * 1024
async function deliver(blob: Blob) {
  if (!blob.size || blob.size > maxFit) return
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if ('toBase64' in bytes && typeof bytes.toBase64 === 'function')
    return window.deliverFit?.(bytes.toBase64())
  let raw = ''
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return window.deliverFit?.(btoa(raw))
}

function portrait(photo: string, fit?: PhotoFit) {
  const image = {
    photo: new Blob([Uint8Array.from(atob(photo), (c) => c.charCodeAt(0))], { type: 'image/jpeg' }),
  }
  // Pocket's learnt/made pair is memory-only. Never set the SDK's keep key.
  // An unavailable host cache simply fits the photo again.
  if (fit && 'made' in fit && fit.made.length <= 4 * Math.ceil(maxFit / 3)) {
    const decode = (Uint8Array as typeof Uint8Array & { fromBase64?: (s: string) => Uint8Array<ArrayBuffer> })
      .fromBase64
    const bytes = decode ? decode(fit.made) : Uint8Array.from(atob(fit.made), (c) => c.charCodeAt(0))
    if (bytes.length <= maxFit) return { ...image, made: new Blob([bytes]) }
  }
  if (fit && 'learn' in fit && window.deliverFit)
    return { ...image, learnt: (blob: Blob) => void deliver(blob).catch(() => {}) }
  return image
}

async function synthesize(worker: Worker, job: number, text: string, signal: AbortSignal) {
  const chunks: Float32Array[] = []
  await new Promise<void>((resolve, reject) => {
    const fail = () => reject(Error('Mara speech failed'))
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    worker.onerror = fail
    worker.onmessage = ({ data }: MessageEvent<VoiceReply>) => {
      if ('job' in data && data.job !== job) return
      if ('failed' in data) fail()
      if ('sound' in data) chunks.push(data.sound)
      if ('end' in data) resolve()
    }
    worker.postMessage({ say: text, voice, job })
  })
  const length = chunks.reduce((n, c) => n + c.length, 0)
  if (!length) throw Error('Mara returned no audio')
  // Nano appends a fixed 150 ms of zeros after sentence punctuation.
  // Preserve the model's own trailing breath and 50 ms of that padding.
  const last = chunks[chunks.length - 1]
  const trim = last.length > 3600 && last.subarray(-3600).every((x) => x === 0) ? 2400 : 0
  const buffer = new AudioBuffer({ sampleRate: 24000, length: length - trim })
  let pos = 0
  for (const chunk of chunks) {
    buffer.getChannelData(0).set(chunk.subarray(0, buffer.length - pos), pos)
    pos += chunk.length
  }
  return buffer
}

async function warm(worker: Worker) {
  await new Promise<void>((resolve, reject) => {
    worker.onerror = () => reject(Error('Mara voice unavailable'))
    worker.onmessage = ({ data }: MessageEvent<VoiceReply>) => {
      if ('failed' in data) reject(Error('Mara voice unavailable'))
      if ('voice' in data && data.voice === voice) resolve()
    }
    worker.postMessage({ assets: new URL('/pocket/files/', location.origin).href, storing: true })
    worker.postMessage({ voice })
  })
  // Run the first WASM graph setup alongside the longer portrait load.
  // This synthetic warm-up never reaches the face, history or phone.
  await synthesize(worker, 0, 'Hello.', AbortSignal.timeout(15000))
  worker.onerror = worker.onmessage = null
}

// The packed Mara character skips photo fitting. Exercise the full model
// stack on the same public image before a guest claims this one-use page.
async function primePhoto() {
  const response = await fetch('/pocket/files/people/mara-big.jpg')
  if (!response.ok) throw Error('Missing guest standby image')
  return { photo: await response.blob() }
}

export async function makeMara(
  element: HTMLElement,
  externalVoice = false,
  photo?: string,
  guestStandby = false,
  fit?: PhotoFit
) {
  const sdk = await pocketSDK()
  const identity = photo
    ? portrait(photo, fit)
    : guestStandby
      ? await primePhoto()
      : { character: 'mara' as const }
  const worker = externalVoice ? undefined : new Worker('/pocket/assets/nano-0IiatWPF.js', { type: 'module' })
  const loading = sdk.createAvatar(element, { ...identity, thrifty: true, voice, progress: () => {} })
  const [face] = await Promise.all([loading as Promise<Follower>, worker && warm(worker)]).catch((error) => {
    worker?.terminate()
    void loading.then(
      (loaded) => loaded.destroy(),
      () => {}
    )
    throw error
  })

  let mark = await enableMotion(face.live, window.predictMotion)
  let unused = !photo
  let hidden = false
  const lifetime = new AbortController()
  let job = 0
  let busy = false
  let until = 0
  let finish = 0
  function reset() {
    clearTimeout(finish)
    until = 0
    if (!lifetime.signal.aborted) {
      worker?.postMessage({ stop: true })
      face.stop()
    }
  }
  return {
    reset,
    // Pocket suspends the planner and paint worker when hidden. Showing it
    // advances the same clock by the time asleep before speech is queued.
    async appear(visible: boolean) {
      if (visible) unused = false
      await face.appear(visible, 1)
      hidden = !visible
    },
    // A private checkout can spend an unused, sleeping engine on one photo.
    // The pinned SDK keeps the loaded model but replaces the live planner.
    async change(jpeg: string, fit?: PhotoFit) {
      lifetime.signal.throwIfAborted()
      if (!hidden || !unused) throw Error('Photo requires an unused standby')
      unused = false
      await face.change(portrait(jpeg, fit))
      lifetime.signal.throwIfAborted()
      mark = await enableMotion(face.live, window.predictMotion)
    },
    async speak(
      text: string,
      onAudio: (buffer: AudioBuffer, at: number) => void,
      turn: AbortSignal,
      provided?: AudioBuffer,
      timings?: LineTimings
    ) {
      const signal = AbortSignal.any([turn, lifetime.signal, AbortSignal.timeout(30000)])
      signal.throwIfAborted()
      if (busy) throw Error('Mara is already speaking')
      unused = false
      busy = true
      try {
        const buffer = provided ?? (worker && (await synthesize(worker, ++job, text, signal)))
        signal.throwIfAborted()
        if (!buffer?.length || buffer.sampleRate !== 24000 || buffer.numberOfChannels !== 1)
          throw Error('Mara requires mono 24 kHz audio')

        // Pocket 1.5.1 starts a new plan two frames beyond its measured
        // prediction cost. The first plan has step timings but no average.
        const startup = Object.values(face.stats?.steps ?? {}).reduce((total, ms) => total + ms, 0)
        const cost = face.stats?.cost || startup || 300
        const lead = Math.min(1200, Math.ceil(1.15 * cost) + 120)
        const now = performance.now()
        // Follow() snaps the first audio sample to the nearest 40 ms
        // motion frame. Put the sender on that same grid, once per burst.
        // A quiet native planner can cover the first two frames itself.
        // Keep its measured compute budget plus at least 20 ms for polling.
        const early = until <= now && mark?.early() ? 80 : 0
        const epoch = face.live?.zero
        const planned =
          epoch && Number.isFinite(epoch)
            ? epoch +
              Math.ceil((performance.timeOrigin + now + lead - early - 20 - epoch) / 40) * 40 -
              performance.timeOrigin
            : now + lead
        const start = Math.max(planned, until)
        const contiguous = start === until
        clearTimeout(finish)
        face.follow(buffer.getChannelData(0), performance.timeOrigin + start)
        mark?.(buffer.length, timings)
        until = start + buffer.duration * 1000
        // Appending the next waveform before this deadline keeps Pocket on
        // one timeline. If none arrives, release the final three motion
        // frames early enough for the planner to return to idle smoothly.
        // Allow the withheld 120 ms and one frame for the planner's
        // polling and rounding, in addition to its prediction budget.
        finish = window.setTimeout(() => face.followed(), Math.max(0, until - now - lead - 160))
        await cueSpeech(start, contiguous, signal, (at) => onAudio(buffer, at), !!provided && early > 0)
      } catch (error) {
        reset()
        throw error
      } finally {
        busy = false
        if (worker) worker.onerror = worker.onmessage = null
      }
    },
    close() {
      if (lifetime.signal.aborted) return
      lifetime.abort()
      clearTimeout(finish)
      worker?.terminate()
      face.destroy()
    },
  }
}
