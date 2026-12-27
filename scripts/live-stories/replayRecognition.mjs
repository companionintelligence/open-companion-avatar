import { completeTranscript, firstVoice } from '../../apps/proxy/src/upstreams/voiceRace.ts'

const now = () => performance.timeOrigin + performance.now()
const bytesPerMs = 32 // mono 16 kHz signed PCM16LE
const frameBytes = 20 * bytesPerMs

/**
 * Pace a private push-to-talk recording into one release, local decoder first.
 * Internal pauses never enqueue guesses. End of file is explicit release.
 * The 1.5% threshold is only a repeatable acoustic timing reference.
 * Supply a backup only if it is also authorized to receive the audio.
 */
export async function replayRecognition(
  pcm,
  decode,
  { signal = new AbortController().signal, startMs = now(), backup } = {}
) {
  if (!Buffer.isBuffer(pcm) || pcm.length % 2 || pcm.length < 8000 || pcm.length > 640000) {
    throw Error('Expected 0.25–20 seconds of mono PCM16LE at 16 kHz')
  }
  if (!Number.isFinite(startMs)) throw Error('Invalid playback start')
  const frames = Buffer.alloc(pcm.length)
  let firstMs
  let lastMs
  let frameDelayMs = 0
  for (let i = 0; i < pcm.length; i += frameBytes) {
    const end = Math.min(i + frameBytes, pcm.length)
    const due = startMs + end / bytesPerMs
    for (let remaining = due - now(); remaining > 0; remaining = due - now()) {
      signal.throwIfAborted()
      await new Promise((resolve) => setTimeout(resolve, Math.min(20, Math.ceil(remaining))))
    }
    signal.throwIfAborted()
    frameDelayMs = Math.max(frameDelayMs, now() - due)
    pcm.copy(frames, i, i, end)
    for (let k = i; k < end; k += 2) {
      if (Math.abs(frames.readInt16LE(k)) > 0.015 * 32768) {
        lastMs = k / bytesPerMs
        firstMs ??= lastMs
      }
    }
  }
  if (lastMs === undefined) throw Error('No audible speech')
  const releaseMs = now() - startMs
  const result = await firstVoice(
    signal,
    (active) => decode(frames, active),
    backup ? (active) => backup(frames, active) : undefined,
    completeTranscript,
    100
  )
  const readyMs = now() - startMs
  signal.throwIfAborted()
  return {
    result,
    timing: {
      firstMs,
      lastMs,
      durationMs: pcm.length / bytesPerMs,
      releaseMs,
      readyMs,
      frameDelayMs,
      afterSpeechMs: readyMs - lastMs
    }
  }
}
