import { setTimeout as delay } from 'node:timers/promises'
import { recognizeClip } from './call-renderer.mjs'

// The native call workers need no face model. Start listening immediately,
// while the selected still is visible. Switch to live animation at a phrase
// boundary, without replaying audio or changing its cumulative offsets.
export function guestVoice(pending, recognize, signal, fail, park, track) {
  let view
  const deadline = setTimeout(() => {
    if (!signal.aborted) fail()
  }, 25000).unref()
  const stop = () => clearTimeout(deadline)
  signal.addEventListener('abort', stop, { once: true })
  pending.then(
    (camera) => {
      stop()
      if (signal.aborted) camera.close()
      else view = camera
    },
    () => {
      stop()
      if (!signal.aborted) fail()
    }
  )
  return {
    get fitting() {
      return !view || !!track?.speaking()
    },
    close() {
      view?.close()
    },
    park,
    transcribe(pcm, turn) {
      if (view) return view.transcribe(pcm, turn)
      return recognizeClip(pcm, turn, recognize, async () => {
        const camera = await pending
        signal.throwIfAborted()
        turn.throwIfAborted()
        return camera.transcribe(pcm, turn, { backupOnly: true })
      })
    },
    async speak(text, audio, turn, position, clip) {
      turn.throwIfAborted()
      if (view && !track?.speaking()) return view.speak(text, audio, turn, position, clip)
      audio(clip.pcm, clip.timings)
      track?.speak(clip, position, turn)
      // The phone queues PCM continuously. Allow the next phrase time to
      // cross the network, including the first plan if the face is ready.
      const ms = Buffer.byteLength(clip.pcm, 'base64') / 48
      if (ms > 200) await delay(ms - 200, undefined, { signal: turn })
    },
  }
}
