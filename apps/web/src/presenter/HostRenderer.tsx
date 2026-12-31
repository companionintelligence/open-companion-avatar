// Runs inside a fresh, isolated browser context on the private machine.
// Calls go over Playwright's local pipe. The phone never opens this page.
import { createRoot } from 'react-dom/client'
import { voice, warmVoices } from '../ensemble/voices'
import { Dictation } from '../neural/dictation'
import { Gaussian } from '../neural/Gaussian'
import { voicesByHead, type Speech } from '../neural/voice'
import { makeMara } from './hostMara'

type Actor = keyof typeof voicesByHead | 'mara'
declare global {
  interface Window {
    deliverAudio: (id: number, pcm: string) => Promise<void>
    rendererFailed: () => void
    studio: {
      open: (actor: Actor) => Promise<void>
      listen: (pcm: string) => Promise<string>
      speak: (turn: { id: number; text: string }) => Promise<void>
      stop: (id: number) => void
    }
  }
}

function encode(buffer: AudioBuffer) {
  if (buffer.sampleRate !== 24000 || buffer.numberOfChannels !== 1) throw Error('Invalid speech format')
  const samples = buffer.getChannelData(0)
  const bytes = new DataView(new ArrayBuffer(2 * samples.length))
  for (let i = 0; i < samples.length; i++)
    bytes.setInt16(i * 2, Math.max(-32768, Math.min(32767, samples[i] * 32768)), true)
  const data = new Uint8Array(bytes.buffer)
  let out = ''
  for (let i = 0; i < data.length; i += 8192) out += String.fromCharCode(...data.subarray(i, i + 8192))
  return btoa(out)
}

async function makeGaussian(stage: HTMLElement, name: keyof typeof voicesByHead) {
  const root = createRoot(stage)
  const cast = { people: [{ voice: voicesByHead[name] }] }
  const show = (speech: Speech | null, onReady?: () => void) =>
    root.render(
      <Gaussian
        name={name}
        speech={speech}
        thinking={false}
        onReady={onReady}
        onError={window.rendererFailed}
      />
    )
  await Promise.all([warmVoices(cast), new Promise<void>((resolve) => show(null, resolve))])
  let until = 0
  const decoder = new OfflineAudioContext(1, 1, 24000)
  return {
    async speak(text: string, onAudio: (buffer: AudioBuffer) => void, signal: AbortSignal) {
      const audio = await voice(cast, 0, text, signal)
      const buffer = await decoder.decodeAudioData(audio)
      signal.throwIfAborted()
      // Synthesize the next phrase while the previous one is playing. Only
      // submit it when its own face animation can start, even on a fast host.
      const wait = until - performance.now()
      if (wait > 0)
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, wait)
          signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer)
              resolve()
            },
            { once: true }
          )
        })
      signal.throwIfAborted()
      onAudio(buffer)
      const start = performance.now()
      until = start + buffer.duration * 1000
      show({ text, start, duration: buffer.duration })
    },
    close: () => root.unmount(),
    reset() {
      until = 0
      show(null)
    },
  }
}

if (location.hostname === '127.0.0.1' && typeof window.deliverAudio === 'function') {
  const ears = new Dictation()
  let active: { id: number; controller: AbortController } | undefined
  let face: Awaited<ReturnType<typeof makeGaussian | typeof makeMara>>
  window.studio = {
    async open(name) {
      const stage = document.getElementById('stage')!
      const [loaded] = await Promise.all([
        name === 'mara' ? makeMara(stage) : makeGaussian(stage, name),
        ears.loadRecognizer(() => {}),
      ])
      face = loaded
    },
    listen(pcm) {
      const data = atob(pcm)
      const samples = new Float32Array(data.length / 2)
      for (let i = 0; i < samples.length; i++) {
        const bits = data.charCodeAt(2 * i) | (data.charCodeAt(2 * i + 1) << 8)
        samples[i] = ((bits << 16) >> 16) / 32768
      }
      return ears.transcribe(samples)
    },
    async speak({ id, text }) {
      const controller = new AbortController()
      active = { id, controller }
      let delivered: Promise<void> | undefined
      await face.speak(
        text,
        (buffer) => {
          if (!controller.signal.aborted) delivered = window.deliverAudio(id, encode(buffer))
        },
        controller.signal
      )
      await delivered
    },
    stop(id) {
      if (active?.id !== id) return
      active.controller.abort()
      if ('reset' in face) face.reset()
    },
  }
  window.addEventListener('pagehide', () => {
    ears.close()
    active?.controller.abort()
    face?.close()
  })
}
