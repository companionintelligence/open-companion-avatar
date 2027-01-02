import type { Face, SpeechClip } from './pocket'
import type { measureLips } from '../presenter/measureLips'
import { voice } from '../ensemble/voices'

export type Speech = { text: string; start: number; duration: number; lips?: ReturnType<typeof measureLips> }

// Avoid the platform default. It can route text to a network TTS service.
export function localVoices() {
  return window.speechSynthesis?.getVoices().filter((voice) => voice.localService && /^en(-|$)/i.test(voice.lang)) ?? []
}

export const voicesByHead = { jane: 'Everly', jack: 'Easton', john: 'Hugh', sasha: 'Imogen' }
export function playLine(
  face: Face | undefined,
  text: string,
  name: string,
  neural: boolean,
  animate: (speech: Speech | null) => void,
  finished: (problem?: string) => void,
  prepared?: ArrayBuffer,
  following?: SpeechClip
) {
  let done = false
  let timer: number
  const finish = (problem?: string) => {
    if (done) return
    done = true
    window.clearTimeout(timer)
    animate(null)
    finished(problem)
  }
  if (face) {
    void (prepared ? face.speak(text, prepared, following) : face.speak(text)).then(
      () => finish(),
      () => finish('Voice unavailable. Try playing the line again.')
    )
    return () => {
      if (!done) {
        finish()
        face.stop()
      }
    }
  }
  const index = Object.keys(voicesByHead).indexOf(name)
  if (neural && index >= 0 && window.AudioContext) {
    const context = new AudioContext()
    const controller = new AbortController()
    const { signal } = controller
    const cast = { people: [{ voice: Object.values(voicesByHead)[index] }] }
    const speak = async () => {
      await context.resume()
      const audio = prepared ?? await voice(cast, 0, text, signal)
      signal.throwIfAborted()
      const buffer = await context.decodeAudioData(audio)
      signal.throwIfAborted()
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(context.destination)
      source.onended = () => {
        finish()
        if (context.state !== 'closed') void context.close()
      }
      source.start()
      animate({ text, duration: buffer.duration, start: performance.now() })
    }
    void speak().catch(() => {
      if (context.state !== 'closed') void context.close()
      finish('Neural voice unavailable. Switch to device voices in Portraits.')
    })
    return () => {
      if (done) return
      controller.abort()
      void context.close()
      finish()
    }
  }
  const voices = localVoices()
  const duration = Math.max(1, text.length / 14)
  const move = () => {
    if (!done) animate({ text, duration, start: performance.now() })
  }
  if (!voices.length) {
    move()
    timer = window.setTimeout(() => finish('Caption only. No local English voice is installed.'), duration * 1000)
    return () => finish()
  }
  const line = new SpeechSynthesisUtterance(text)
  line.voice = voices[Math.max(0, index) % voices.length]
  line.lang = line.voice.lang
  line.onstart = move
  line.onend = () => finish()
  line.onerror = () => finish('Voice unavailable. The caption is still here.')
  window.speechSynthesis.speak(line)
  return () => {
    if (!done) {
      finish()
      window.speechSynthesis.cancel()
    }
  }
}
