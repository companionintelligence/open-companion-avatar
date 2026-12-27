import {
  articulation,
  getAudioGraph,
  type Actor,
  type AgentService,
  type CastPerformance,
  type Role
} from '@ci-avatar/core'

export function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const done = () => {
      signal.removeEventListener('abort', abort)
      resolve()
    }
    const timer = window.setTimeout(done, ms)
    function abort() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

function deviceSpeech(person: Actor, words: string, signal: AbortSignal) {
  const voices = window.speechSynthesis?.getVoices().filter((v) => v.localService && v.lang.startsWith('en'))
  if (!voices?.length || typeof SpeechSynthesisUtterance === 'undefined') return
  const hash = Array.from(person.voice).reduce((v, c) => v * 31 + c.charCodeAt(0), 0)
  return new Promise<void>((resolve, reject) => {
    const line = new SpeechSynthesisUtterance(words)
    line.voice = voices[hash % voices.length]
    line.rate = 0.91 + (hash % 10) * 0.017
    line.pitch = 0.87 + (hash % 13) * 0.022
    const abort = () => {
      speechSynthesis.cancel()
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    line.onend = () => {
      signal.removeEventListener('abort', abort)
      resolve()
    }
    line.onerror = () => {
      signal.removeEventListener('abort', abort)
      reject(Error('Speech unavailable'))
    }
    speechSynthesis.speak(line)
  })
}

/** Route the lead through the existing analyser and use the cast rigs for the others. */
export async function perform(
  person: Actor,
  role: Role | 2 | 3,
  show: CastPerformance,
  words: string,
  clip: ArrayBuffer | undefined,
  agent: AgentService,
  signal: AbortSignal,
  silent: () => void
) {
  signal.throwIfAborted()
  show.guestSpeaking = role === 2
  show.visitorSpeaking = role === 3
  show.speaking = role === 2 || role === 3 ? undefined : role
  show.since = performance.now()
  try {
    if (clip && role === 0 && show.partner) {
      const stop = () => agent.services.tts.actions.stopSpeaking()
      signal.addEventListener('abort', stop, { once: true })
      try {
        await agent.services.tts.actions.playAudioBuffer(clip)
      } finally {
        signal.removeEventListener('abort', stop)
      }
      return
    }
    const graph = getAudioGraph()
    if (clip && graph) {
      const { context } = graph
      const buffer = await context.decodeAudioData(clip.slice(0))
      signal.throwIfAborted()
      const source = context.createBufferSource()
      source.buffer = buffer
      const gain = context.createGain()
      gain.gain.value = window.globalTTSVolume ?? 1
      const pan = context.createStereoPanner()
      pan.pan.value = role === 3 ? -0.18 : role ? 0.27 : -0.25
      source.connect(gain).connect(pan).connect(context.destination)
      const start = context.currentTime
      show.voice = () => articulation(buffer, context.currentTime - start)
      const stop = () => source.stop()
      signal.addEventListener('abort', stop, { once: true })
      try {
        await new Promise<void>((done) => {
          source.onended = () => done()
          source.start()
        })
      } finally {
        signal.removeEventListener('abort', stop)
        source.disconnect()
        gain.disconnect()
        pan.disconnect()
      }
      return
    }
    const playback = deviceSpeech(person, words, signal)
    if (!playback) throw Error('No local voice')
    await playback
  } catch {
    signal.throwIfAborted()
    silent()
    await delay(Math.max(2100, words.length * 60), signal)
  } finally {
    if (!signal.aborted) {
      show.guestSpeaking = false
      show.visitorSpeaking = false
      show.speaking = undefined
      show.voice = undefined
    }
  }
}
