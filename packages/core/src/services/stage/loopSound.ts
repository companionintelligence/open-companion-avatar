import { getAudioGraph, resumeAudioGraph } from '../tts/audioGraph'

/** A sound that is heard once from its beginning to its end. */
export interface ShortSound {
  src: string
  /** 1 when left out. */
  volume?: number
}

/**
 * A sound that goes round for as long as something is on. An encoder adds silence at both ends of a file, which would
 * be heard as a gap each time round, so the file holds its loop and half a second more: playback goes round `loop`
 * seconds from a tenth of a second in.
 */
export interface LoopSound extends ShortSound {
  /** Seconds in one turn of the loop. */
  loop: number
}

/** A place in the world, metres. */
interface Place {
  x: number
  y: number
  z: number
}

export interface Playing {
  /** Louder or quieter than its own volume, from 0 to 1. */
  level: (share: number) => void
  /** Seconds from the start of its file to what is heard now, counting on each time round. Undefined until it is heard. */
  at: () => number | undefined
  stop: () => void
}

const start = 0.1

/** What makes a sound come from a place in the world, and grow quieter with the distance to it. */
function heardFrom(context: AudioContext, at: Place): PannerNode {
  const panner = context.createPanner()
  panner.panningModel = 'HRTF'
  panner.distanceModel = 'inverse'
  panner.refDistance = 1.2
  panner.rolloffFactor = 0.8
  panner.positionX.value = at.x
  panner.positionY.value = at.y
  panner.positionZ.value = at.z
  panner.connect(context.destination)
  return panner
}

const bytesOf = async (src: string) => {
  const response = await fetch(src)
  if (!response.ok) throw new Error(`${src} answered ${response.status}`)
  return response.arrayBuffer()
}
const lost = (error: unknown) => console.warn('[stage] a sound did not load:', error)

/**
 * A bell to be rung: the function that is returned plays the sound from a place in the world. Its file is fetched right
 * away, or the first stroke would be heard after the hand has left the cord. Silent where there is no audio, and while
 * the page is hidden.
 */
export function readySound({ src, volume = 1 }: ShortSound): (at: Place) => void {
  const bytes = bytesOf(src)
  bytes.catch(lost)
  let sound: Promise<AudioBuffer> | undefined
  return (at) => {
    const graph = getAudioGraph()
    if (!graph || document.hidden) return
    const { context } = graph
    void resumeAudioGraph()
    // One that is decoded here would be gone from the first copy.
    sound ??= bytes.then((all) =>
      context.decodeAudioData(all).catch((error: unknown) => {
        lost(error)
        throw error
      })
    )
    sound
      .then((buffer) => {
        const source = context.createBufferSource()
        const gain = context.createGain()
        source.buffer = buffer
        gain.gain.value = volume
        const panner = heardFrom(context, at)
        source.connect(gain).connect(panner)
        source.onended = () => panner.disconnect()
        source.start()
      })
      // What did not load has been said already.
      .catch(() => {})
  }
}

/**
 * Play a loop from a place in the world, until it is stopped. Silent where there is no audio, and while the page is
 * hidden: a stove that nobody can see, or turn off, is not to be heard behind another page.
 */
export function playLoop({ src, loop, volume = 1 }: LoopSound, at: Place): Playing {
  const graph = getAudioGraph()
  if (!graph) return { level: () => {}, at: () => undefined, stop: () => {} }
  const { context } = graph
  void resumeAudioGraph()
  const gain = context.createGain()
  gain.gain.value = 0
  const panner = heardFrom(context, at)
  gain.connect(panner)

  let share = 1
  let source: AudioBufferSourceNode | undefined
  let began = 0
  let stopped = false
  const level = (next: number, seconds = 0.25) => {
    share = next
    const heard = document.hidden ? 0 : share
    if (source) gain.gain.setTargetAtTime(volume * heard, context.currentTime, seconds)
  }
  const seen = () => level(share)
  document.addEventListener('visibilitychange', seen)
  bytesOf(src)
    .then((bytes) => context.decodeAudioData(bytes))
    .then((buffer) => {
      if (stopped) return
      source = context.createBufferSource()
      source.buffer = buffer
      source.loop = true
      source.loopStart = start
      source.loopEnd = Math.min(buffer.duration, start + loop)
      source.connect(gain)
      source.start(0, start)
      began = context.currentTime
      level(share)
    })
    .catch(lost)

  return {
    level: (next) => level(next),
    at: () =>
      source && context.state === 'running'
        ? start + context.currentTime - began - (context.outputLatency || 0)
        : undefined,
    stop() {
      stopped = true
      document.removeEventListener('visibilitychange', seen)
      level(0, 0.15)
      source?.stop(context.currentTime + 1)
      source = undefined
      setTimeout(() => panner.disconnect(), 1200)
    }
  }
}
