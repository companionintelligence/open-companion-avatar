import { loadMicrophone, voicePCM } from '../stt/localPcm'

// A quiet tail ends one turn. Never send silence to the recognizer: a speech
// model may produce plausible words even for an empty clip.
export function speechGate() {
  let voiced = 0
  let quiet = 0
  let started = false
  return (frame: Float32Array) => {
    let power = 0
    for (const sample of frame) power += sample * sample
    const audible = Math.sqrt(power / frame.length) > 0.009
    if (audible) {
      quiet = 0
      voiced++
      if (voiced >= 4) started = true
    } else {
      quiet++
      if (!started && quiet > 2) voiced = 0
    }
    return !started ? 'waiting' : quiet >= 15 ? 'done' : 'speaking'
  }
}

function stopTracks(stream: MediaStream) {
  stream.getTracks().forEach((t) => t.stop())
}

/** Collect short PCM frames without recording a media file. Stop before inference. */
export async function capturePhrase(audio: AudioContext, signal: AbortSignal): Promise<Float32Array> {
  const failed = () => new Error('No speech captured')
  if (signal.aborted) throw failed()
  const rate = audio.sampleRate
  const frames = await new Promise<Float32Array[]>((resolve, reject) => {
    let done = false
    let stream: MediaStream | undefined
    let source: MediaStreamAudioSourceNode | undefined
    let worklet: AudioWorkletNode | undefined
    const chunks: Float32Array[] = []
    let timeout = setTimeout(abort, 30000)
    function finish(saved = false) {
      if (done) return
      done = true
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
      if (stream) stopTracks(stream)
      if (worklet) {
        worklet.port.onmessage = null
        worklet.port.close()
        worklet.disconnect()
      }
      source?.disconnect()
      if (saved) resolve(chunks)
      else reject(failed())
    }
    function abort() {
      finish()
    }
    signal.addEventListener('abort', abort, { once: true })
    async function begin() {
      await loadMicrophone(audio)
      if (done) return
      const input = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
        video: false
      })
      if (done) return stopTracks(input)
      stream = input
      source = audio.createMediaStreamSource(input)
      worklet = new AudioWorkletNode(audio, 'june-microphone')
      const test = speechGate()
      let window = new Float32Array(Math.round(rate / 20))
      let offset = 0
      let spoken = false
      let elapsed = 0
      clearTimeout(timeout)
      timeout = setTimeout(abort, 16_000)
      worklet.onprocessorerror = abort
      input.getTracks().forEach((track) => track.addEventListener('ended', abort, { once: true }))
      worklet.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        if (done) return
        for (const sample of data) {
          window[offset++] = sample
          if (offset < window.length) continue
          const stage = test(window)
          chunks.push(window)
          elapsed++
          if (stage === 'done') return finish(true)
          if (stage === 'speaking') spoken = true
          // Retain a short pre-roll. Avoid decoding a long silence or
          // submitting a clipped sentence when a noisy room never settles.
          if (!spoken && chunks.length > 12) chunks.shift()
          if ((!spoken && elapsed >= 190) || elapsed >= 290) return abort()
          window = new Float32Array(window.length)
          offset = 0
        }
      }
      source.connect(worklet)
      // The processor copies no input to its output. Keep the graph pulling on WebKit.
      worklet.connect(audio.destination)
    }
    void begin().catch(abort)
  })
  if (signal.aborted) throw failed()
  const pcm = await voicePCM(frames, rate)
  if (signal.aborted) throw failed()
  return new Float32Array(pcm)
}
