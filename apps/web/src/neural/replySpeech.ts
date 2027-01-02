import { proxyOpeningEnd } from '@ci-avatar/core'
import { voice } from '../ensemble/voices'
import type { Face, SpeechClip } from './pocket'
import { playLine, voicesByHead, type Speech } from './voice'

/** Look across token boundaries. Prefer a complete phrase and bound a long
 * unpunctuated opening at a word break. Never cut through a URL or a number. */
export function clauses() {
  let pending = ''
  let first = true
  return (text: string, done = false) => {
    pending += text
    const parts: string[] = []
    while (pending.trim()) {
      // Start at the first clause, then batch the tail. Each additional WAV
      // otherwise resets the renderer and pays another block of video lead.
      const mark = first ? proxyOpeningEnd(pending) : 0
      const limit = first ? 38 : 108
      const space = pending.slice(0, limit + 1).lastIndexOf(' ')
      const cut = pending.length > limit && space > 12 ? space : 0
      const end = (mark && cut ? Math.min(mark, cut) : mark || cut) || (done ? pending.length : 0)
      if (!end) break
      // Preserve the original transcript. Only the voice drops formatting.
      const phrase = pending
        .slice(0, end)
        .replace(/\*\*|__|`/g, '')
        .trim()
      pending = pending.slice(end)
      if (phrase) {
        parts.push(phrase)
        first = false
      }
    }
    return parts
  }
}

/** One turn owns both synthesis and playback. A second WAV can be prepared
 * while the first plays. Only two jobs are materialized at any time. */
export function replySpeech(
  face: Face | undefined,
  name: string,
  neural: boolean,
  animate: (speech: Speech | null) => void,
  signal: AbortSignal,
  notice: (text: string) => void
) {
  const split = clauses()
  const controller = new AbortController()
  const phonon = face ? face.usesPhonon : neural
  const speaker = voicesByHead[name as keyof typeof voicesByHead]
  let cancel: (() => void) | undefined
  const stop = () => {
    controller.abort()
    cancel?.()
  }
  signal.addEventListener('abort', stop, { once: true })
  if (signal.aborted) stop()
  let last: SpeechClip | undefined
  let playing = Promise.resolve()
  let preparing = Promise.resolve()
  function push(fragment: string, done = false) {
    if (controller.signal.aborted) return
    for (const text of split(fragment, done)) {
      const prior = playing
      const wav = preparing.then(async () => {
        controller.signal.throwIfAborted()
        if (phonon && speaker) return voice({ people: [{ voice: speaker }] }, 0, text, controller.signal)
      })
      const clip: SpeechClip = { wav }
      if (last) last.next = clip
      last = clip
      // The next synthesis waits for this WAV and the previous playback, never for this playback.
      preparing = Promise.all([prior, wav]).then(
        () => {},
        () => {}
      )
      playing = Promise.all([prior, wav])
        .then(([, audio]) => {
          if (controller.signal.aborted) return
          return new Promise<void>((resolve) => {
            cancel = playLine(
              face,
              text,
              name,
              neural,
              animate,
              (error) => {
                cancel = undefined
                if (error && !controller.signal.aborted) {
                  notice(error)
                  stop()
                }
                resolve()
              },
              audio,
              clip.next
            )
          })
        })
        .catch(() => {
          if (!controller.signal.aborted) notice('Speech unavailable. The answer is still shown.')
          stop()
        })
    }
  }
  return {
    push,
    async finish() {
      push('', true)
      await playing
      signal.removeEventListener('abort', stop)
    },
    stop
  }
}
