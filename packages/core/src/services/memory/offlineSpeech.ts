import { capturePhrase } from './capturePhrase'

export interface OfflineSpeech {
  prime(): void
  listen(signal: AbortSignal, options?: { onProcessing?: () => void }): Promise<string>
}

export function supportsOfflineSpeech() {
  return (
    import.meta.env.VITE_MOBILE_STORE_BUILD !== 'true' &&
    globalThis.isSecureContext &&
    typeof Worker !== 'undefined' &&
    typeof WebAssembly !== 'undefined' &&
    typeof AudioContext !== 'undefined' &&
    typeof AudioWorkletNode !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  )
}

const unavailable = () => new Error('Local transcription unavailable')

/** Model assets load before the microphone can be opened. No visit or account enters the worker. */
export async function loadOfflineSpeech(
  signal: AbortSignal,
  onStatus: (message: string) => void
): Promise<OfflineSpeech> {
  if (!supportsOfflineSpeech() || signal.aborted) throw unavailable()
  const worker = new Worker(new URL('./recognize.worker.ts', import.meta.url), {
    type: 'module'
  })
  let audio: AudioContext | undefined
  let sequence = 0
  let busy = false
  let disposed = false
  let rejectPending: (() => void) | undefined
  function dispose() {
    if (disposed) return
    disposed = true
    signal.removeEventListener('abort', dispose)
    worker.terminate()
    rejectPending?.()
    if (audio) void audio.close().catch(() => {})
    audio = undefined
  }
  signal.addEventListener('abort', dispose, { once: true })
  worker.onerror = worker.onmessageerror = dispose
  function run(stop: AbortSignal, samples?: Float32Array) {
    const id = ++sequence
    return new Promise<string>((resolve, reject) => {
      if (disposed || stop.aborted || rejectPending) return reject(unavailable())
      const fail = () => {
        clear()
        reject(unavailable())
      }
      const timer = setTimeout(
        () => {
          fail()
          dispose()
        },
        samples ? 30_000 : 180_000
      )
      const clear = () => {
        clearTimeout(timer)
        stop.removeEventListener('abort', fail)
        worker.onmessage = null
        rejectPending = undefined
      }
      rejectPending = fail
      stop.addEventListener('abort', fail, { once: true })
      worker.onmessage = ({ data }) => {
        if (data?.id !== id) return
        if (typeof data.progress === 'number') {
          onStatus('Downloading speech recognition · ' + data.progress + '%')
          return
        }
        if (typeof data.text !== 'string' || (!samples && data.text !== 'ready')) return fail()
        clear()
        resolve(data.text)
      }
      try {
        worker.postMessage({ id, samples }, samples ? [samples.buffer] : [])
      } catch {
        fail()
      }
    })
  }
  onStatus('Preparing speech recognition on this device…')
  try {
    await run(signal)
  } catch {
    dispose()
    throw unavailable()
  }
  function prime() {
    if (disposed) return
    if (!audio || audio.state === 'closed') audio = new AudioContext()
    if (audio.state !== 'running') void audio.resume().catch(() => {})
  }
  return {
    prime,
    async listen(stop, options) {
      if (disposed || busy || stop.aborted || document.hidden) throw unavailable()
      busy = true
      const cancel = new AbortController()
      const abort = () => cancel.abort()
      const hidden = () => {
        if (document.hidden) abort()
      }
      signal.addEventListener('abort', abort, { once: true })
      stop.addEventListener('abort', abort, { once: true })
      document.addEventListener('visibilitychange', hidden)
      try {
        prime()
        if (!audio) throw unavailable()
        const samples = await capturePhrase(audio, cancel.signal)
        if (cancel.signal.aborted) throw unavailable()
        options?.onProcessing?.()
        const result = (await run(cancel.signal, samples)).trim()
        if (cancel.signal.aborted || !result || result.length > 220) throw unavailable()
        return result
      } finally {
        busy = false
        signal.removeEventListener('abort', abort)
        stop.removeEventListener('abort', abort)
        document.removeEventListener('visibilitychange', hidden)
      }
    }
  }
}
