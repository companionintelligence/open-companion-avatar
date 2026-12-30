import type { SharedAudioGraph } from './audioGraph'

export const timedPcm = 'audio/vnd.ci.timed-pcm'
export const progressivePcm = 'audio/vnd.ci.stream-pcm'
const maxHeader = 65536

interface Cues {
  faceId?: string
  words: string[]
  wtimes: number[]
  wdurations: number[]
  visemes?: string[]
  vtimes?: number[]
  vdurations?: number[]
}

function validTrack(items: unknown, times: unknown, durations: unknown) {
  return (
    Array.isArray(items) &&
    items.every((item) => typeof item === 'string') &&
    [times, durations].every(
      (track) =>
        Array.isArray(track) &&
        track.length === items.length &&
        track.every((value) => Number.isFinite(value) && value >= 0)
    )
  )
}

function speechReader(body: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const reader = body.getReader()
  const cancel = () => {
    void reader.cancel().catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  const close = () => {
    signal.removeEventListener('abort', cancel)
    cancel()
  }
  return { reader, close }
}

/** Negotiated raw mono s16le. Its length is unknown until the last packet. */
export function openProgressiveStream(body: ReadableStream<Uint8Array>, type: string, signal: AbortSignal) {
  const match = /^audio\/vnd\.ci\.stream-pcm;\s*rate=(\d{4,5})$/i.exec(type)
  const rate = Number(match?.[1])
  if (!Number.isInteger(rate) || rate < 8000 || rate > 48000 || signal.aborted) {
    void body.cancel().catch(() => {})
    signal.throwIfAborted()
    throw new Error('Invalid streaming speech rate')
  }
  return { ...speechReader(body, signal), signal, rate, frames: undefined, initial: new Uint8Array(0) }
}

// One bounded, newline-terminated metadata record, then mono little-endian PCM.
// Reading the header separately lets the existing queue prefetch the next breath
// without scheduling a sound or moving the avatar before its turn.
export async function openTimedStream(body: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const { reader, close } = speechReader(body, signal)
  try {
    signal.throwIfAborted()
    const header = new Uint8Array(maxHeader)
    let length = 0
    while (true) {
      const { value, done } = await reader.read()
      signal.throwIfAborted()
      if (done) throw new Error('Missing timed speech header')
      const end = value.indexOf(10)
      const count = end < 0 ? value.length : end
      if (count + length >= maxHeader) throw new Error('Oversized timed speech header')
      header.set(value.subarray(0, count), length)
      length += count
      if (end < 0) continue
      const {
        rate,
        frames,
        timings: t
      }: { rate: number; frames: number; timings: Cues } = JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(header.subarray(0, length))
      )
      if (
        !Number.isInteger(rate) ||
        rate < 8000 ||
        rate > 48000 ||
        !Number.isInteger(frames) ||
        frames < 1 ||
        frames > rate * 120 ||
        !t ||
        !validTrack(t.words, t.wtimes, t.wdurations) ||
        ((t.visemes !== undefined || t.vtimes !== undefined || t.vdurations !== undefined) &&
          !validTrack(t.visemes, t.vtimes, t.vdurations))
      )
        throw new Error('Invalid timed speech metadata')
      return {
        rate,
        frames,
        timings: t,
        initial: value.subarray(end + 1),
        reader,
        signal,
        close
      }
    }
  } catch (e) {
    close()
    throw e
  }
}

export type TimedStream = Awaited<ReturnType<typeof openTimedStream>>
export type ProgressiveStream = ReturnType<typeof openProgressiveStream>

// One gain and one shared lip-sync clock for the whole reply. A small first
// block starts playback, larger follow-ups tolerate network and render jitter.
export async function playTimedStream(
  stream: TimedStream | ProgressiveStream,
  graph: SharedAudioGraph,
  volume: number,
  start: (at: number) => void,
  slipped: (seconds: number) => void,
  progress?: (duration: number, complete: boolean) => void
) {
  const { context, analyser } = graph
  const { signal, reader, frames, rate } = stream
  const active = new Set<AudioBufferSourceNode>()
  let gain: GainNode | undefined
  let wake: (() => void) | undefined
  const stop = () => {
    for (const source of active) {
      source.onended = null
      source.stop()
      source.disconnect()
    }
    active.clear()
    wake?.()
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    signal.throwIfAborted()
    if (context.state !== 'running') {
      // A browser awaiting a gesture can leave resume pending indefinitely.
      // Let a cancelled turn settle even if that gesture never arrives.
      await new Promise<void>((resolve, reject) => {
        wake = resolve
        context.resume().then(resolve, reject)
      })
      wake = undefined
    }
    signal.throwIfAborted()
    if (context.state !== 'running') throw new Error('Audio context unavailable')
    gain = context.createGain()
    gain.gain.value = volume
    gain.connect(analyser ?? context.destination)
    let data = stream.initial
    let cursor = 0
    let offset = 0
    const limit = frames ?? rate * 120
    let eof = false
    while (offset < limit && !eof) {
      // A live server may send 20 ms at a time. Filling a 240 ms second block
      // while an 80 ms opening plays would force a gap on a real-time stream.
      const seconds = frames === undefined ? 0.04 : (offset ? 0.24 : 0.08)
      const block = new Uint8Array(Math.min(limit - offset, Math.round(rate * seconds)) * 2)
      let filled = 0
      while (filled < block.length) {
        if (!data.length) {
          const result = await reader.read()
          signal.throwIfAborted()
          if (result.done) {
            if (frames !== undefined || filled % 2 || !(offset || filled)) throw new Error('Truncated timed speech')
            eof = true
            break
          }
          data = result.value
          continue
        }
        const part = data.subarray(0, block.length - filled)
        block.set(part, filled)
        data = data.subarray(part.length)
        filled += part.length
      }
      if (!filled) break
      const count = filled / 2
      const buffer = context.createBuffer(1, count, rate)
      const samples = buffer.getChannelData(0)
      const pcm = new DataView(block.buffer)
      for (let i = 0; i < count; i++) samples[i] = pcm.getInt16(i * 2, true) / 32768
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(gain)
      source.onended = () => {
        source.disconnect()
        active.delete(source)
        wake?.()
      }
      const at = Math.max(context.currentTime, cursor)
      source.start(at)
      active.add(source)
      if (!offset) start(at)
      else if (at > cursor) slipped(at - cursor)
      cursor = at + count / rate
      offset += count
      signal.throwIfAborted()
      if (frames === undefined) progress?.(offset / rate, false)
      // Backpressure even if the server delivered the entire WAV at once.
      if (active.size >= 6) {
        await new Promise<void>((resolve) => {
          wake = resolve
        })
        signal.throwIfAborted()
      }
    }
    if (data.length || (!eof && !(await reader.read()).done)) throw new Error('Extra timed speech data')
    signal.throwIfAborted()
    if (frames === undefined) progress?.(offset / rate, true)
    while (active.size)
      await new Promise<void>((resolve) => {
        wake = resolve
      })
    signal.throwIfAborted()
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
    gain?.disconnect()
    stream.close()
  }
}
