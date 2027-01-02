// Runs inside a fresh, isolated browser context on the private machine.
// Calls go over Playwright's local pipe. The phone never opens this page.
import type { LineTimings } from '@ci-avatar/core/components/duet'
import { createRoot } from 'react-dom/client'
import { voice, warmVoices } from '../ensemble/voices'
import { Dictation } from '../neural/dictation'
import { Gaussian, type GaussianSpeech } from '../neural/Gaussian'
import { voicesByHead } from '../neural/voice'
import { measureLips } from './measureLips'
import { phraseExpression } from './phraseExpression'
import type { CallPreferences } from './session'
import { cueSpeech } from './hostPlayback'
import { makeMara, type PhotoFit } from './hostMara'

type Clip = { pcm: string; timings?: LineTimings }
type Delivery = { gesture?: 'wave'; style?: CallPreferences['style']; reducedMotion?: boolean }
type Actor = keyof typeof voicesByHead | 'mara'
declare global {
  interface Window {
    deliverAudio: (id: number, start: number, clip?: Clip) => Promise<void>
    rendererFailed: () => void
    studio: {
      open: (options: {
        actor: Actor
        native: boolean
        photo?: string
        fit?: PhotoFit
        guestStandby?: boolean
        body?: boolean
        reducedMotion?: boolean
      }) => Promise<void>
      appear: (visible: boolean) => Promise<void>
      change: (jpeg: string, fit?: PhotoFit) => Promise<void>
      listen: (pcm: string) => Promise<string>
      speak: (turn: { id: number; text: string; clip?: Clip } & Delivery) => Promise<void>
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

function decode(pcm: string) {
  const data = atob(pcm)
  const samples = new Float32Array(data.length / 2)
  for (let i = 0; i < samples.length; i++) {
    const bits = data.charCodeAt(2 * i) | (data.charCodeAt(2 * i + 1) << 8)
    samples[i] = ((bits << 16) >> 16) / 32768
  }
  return samples
}

async function makeGaussian(
  stage: HTMLElement,
  name: keyof typeof voicesByHead,
  native: boolean,
  body?: boolean,
  reducedMotion?: boolean
) {
  const root = createRoot(stage)
  const cast = { people: [{ voice: voicesByHead[name] }] }
  const show = (speech: GaussianSpeech | null, onReady?: () => void, paused = false) =>
    root.render(
      <Gaussian
        name={name}
        speech={speech}
        thinking={false}
        paused={paused}
        body={body}
        reducedMotion={reducedMotion}
        onReady={onReady}
        onError={window.rendererFailed}
      />
    )
  await Promise.all([!native && warmVoices(cast), new Promise<void>((resolve) => show(null, resolve))])
  let until = 0
  const decoder = new OfflineAudioContext(1, 1, 24000)
  return {
    // Keep the uploaded splats and shader programs. Wait for React to
    // commit the frame-loop change before starting the browser capture.
    appear: (visible: boolean) => new Promise<void>((ready) => show(null, ready, !visible)),
    async speak(
      text: string,
      onAudio: (buffer: AudioBuffer, at: number, timings?: LineTimings) => void,
      signal: AbortSignal,
      provided?: AudioBuffer,
      timings?: LineTimings,
      delivery: Delivery = {}
    ) {
      const buffer = provided ?? (await decoder.decodeAudioData(await voice(cast, 0, text, signal)))
      const lips = measureLips(text, buffer, timings)
      signal.throwIfAborted()
      const start = await cueSpeech(until, until > performance.now(), signal, (at) =>
        onAudio(buffer, at, lips.timings)
      )
      until = start + buffer.duration * 1000
      // Standbys have no caller preferences until claimed. Preserve a quiet
      // caller's setting during the silent gaps and after an interruption.
      reducedMotion = delivery.reducedMotion ?? reducedMotion
      const expression = reducedMotion
        ? undefined
        : phraseExpression(text, buffer.duration, lips.sample, delivery.style)
      show({ text, start, duration: buffer.duration, lips, gesture: delivery.gesture, expression })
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
    async open({ actor: name, native, photo, fit, guestStandby, body, reducedMotion }) {
      const stage = document.getElementById('stage')!
      const [loaded] = await Promise.all([
        name === 'mara'
          ? makeMara(stage, native, photo, guestStandby, fit)
          : makeGaussian(stage, name, native, body, reducedMotion),
        ears.loadRecognizer(() => {}),
      ])
      face = loaded
    },
    appear(visible) {
      return face.appear(visible)
    },
    async change(jpeg, fit) {
      if (!('change' in face)) throw Error('A photo requires a Pocket renderer')
      await face.change(jpeg, fit)
    },
    listen(pcm) {
      return ears.transcribe(decode(pcm))
    },
    async speak({ id, text, clip, ...delivery }) {
      let supplied: AudioBuffer | undefined
      if (clip) {
        const samples = decode(clip.pcm)
        supplied = new AudioBuffer({ length: samples.length, sampleRate: 24000 })
        supplied.copyToChannel(samples, 0)
      }
      const controller = new AbortController()
      active = { id, controller }
      let delivered: Promise<void> | undefined
      await face.speak(
        text,
        (buffer: AudioBuffer, at: number, timings?: LineTimings) => {
          if (!controller.signal.aborted)
            delivered = window.deliverAudio(
              id,
              performance.timeOrigin + at,
              clip ? undefined : { pcm: encode(buffer), timings }
            )
        },
        controller.signal,
        supplied,
        clip?.timings,
        delivery
      )
      await delivered
    },
    stop(id) {
      if (active?.id !== id) return
      active.controller.abort()
      face.reset()
    },
  }
  window.addEventListener('pagehide', () => {
    ears.close()
    active?.controller.abort()
    face?.close()
  })
}

// Only the local headless host visits this path. This page is disposable,
// and loads neither the speech stack nor a second Pocket engine.
if (location.hostname === '127.0.0.1' && location.search === '?guest') {
  const host = window as Window & { guest?: { open(): Promise<void> } }
  host.guest = {
    async open() {
      const { openGuest } = await import('./guestRig')
      Object.assign(this, await openGuest())
    },
  }
}
