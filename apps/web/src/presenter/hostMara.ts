import { pocketSDK, type Face } from '../neural/pocket'

// Pocket Avatar 1.5.1 accepts a 24 kHz waveform on an absolute millisecond
// timeline. The host never needs to play sound or intercept browser audio.
interface Follower extends Face {
  follow(pcm: Float32Array, at: number): void
  followed(): void
  stats?: { cost: number }
}

type VoiceReply =
  | { voice: string }
  | { failed: string; job?: number }
  | { job: number; sound: Float32Array }
  | { job: number; end: true }

const voice = 'af_heart'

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
  const buffer = new AudioBuffer({ sampleRate: 24000, length })
  let pos = 0
  for (const chunk of chunks) {
    buffer.getChannelData(0).set(chunk, pos)
    pos += chunk.length
  }
  return buffer
}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const timer = window.setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true }
    )
  })
}

export async function makeMara(element: HTMLElement) {
  const sdk = await pocketSDK()
  // Same pinned voice worker as face.speak(), but we need its PCM for the phone.
  const worker = new Worker('/pocket/assets/nano-0IiatWPF.js', { type: 'module' })
  const loading = sdk.createAvatar(element, { character: 'mara', thrifty: true, voice, progress: () => {} })
  const ready = new Promise<void>((resolve, reject) => {
    worker.onerror = () => reject(Error('Mara voice unavailable'))
    worker.onmessage = ({ data }: MessageEvent<VoiceReply>) => {
      if ('failed' in data) reject(Error('Mara voice unavailable'))
      if ('voice' in data && data.voice === voice) resolve()
    }
    worker.postMessage({ assets: new URL('/pocket/files/', location.origin).href, storing: true })
    worker.postMessage({ voice })
  })
  const [face] = await Promise.all([loading as Promise<Follower>, ready]).catch((error) => {
    worker.terminate()
    void loading.then(
      (loaded) => loaded.destroy(),
      () => {}
    )
    throw error
  })
  worker.onerror = worker.onmessage = null

  const lifetime = new AbortController()
  let job = 0
  let busy = false
  return {
    async speak(text: string, onAudio: (buffer: AudioBuffer) => void, turn: AbortSignal) {
      const signal = AbortSignal.any([turn, lifetime.signal, AbortSignal.timeout(30000)])
      signal.throwIfAborted()
      if (busy) throw Error('Mara is already speaking')
      busy = true
      try {
        const buffer = await synthesize(worker, ++job, text, signal)
        signal.throwIfAborted()
        // Reserve the model's measured planning cost and three 40 ms
        // frames, so the renderer can prepare the opening mouth motion.
        const lead = Math.min(1200, Math.ceil(1.15 * (face.stats?.cost || 300)) + 120)
        face.follow(buffer.getChannelData(0), performance.timeOrigin + performance.now() + lead)
        await delay(lead, signal)
        onAudio(buffer)
        await delay(buffer.duration * 1000, signal)
        face.followed()
      } catch (error) {
        if (!lifetime.signal.aborted) {
          worker.postMessage({ stop: true })
          face.stop()
        }
        throw error
      } finally {
        busy = false
        worker.onerror = worker.onmessage = null
      }
    },
    close() {
      if (lifetime.signal.aborted) return
      lifetime.abort()
      worker.terminate()
      face.destroy()
    },
  }
}
