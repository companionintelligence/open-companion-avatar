/**
 * Breath chunking for streamed LLM replies. A breath is one piece of reply that TTS speaks at a time.
 *
 * Fragments are buffered until the buffer reaches the minimum length. The next fragment with a
 * ., ,, ! or ? closes the breath at that mark, and the text after the mark opens the next breath.
 * finish() returns whatever is still buffered, so a short reply or the last clause is not lost.
 */

export const MIN_BREATH_LENGTH = 20

export interface BreathSplitter {
  /** Adds a streamed fragment. Returns the breath it closed, or null while the breath is still open. */
  push: (fragment: string) => string | null
  /** Ends the stream. Returns the buffered text as the last breath, or null when nothing is left to speak. */
  finish: () => string | null
}

export const createBreathSplitter = (minLength: number = MIN_BREATH_LENGTH): BreathSplitter => {
  let buffer = ''

  return {
    push(fragment) {
      if (buffer.length < minLength) {
        buffer += fragment
        return null
      }

      const boundary = fragment.search(/[.,!?]/)
      if (boundary < 0) {
        buffer += fragment
        return null
      }

      const end = boundary + 1
      const breath = buffer + fragment.slice(0, end)
      buffer = fragment.slice(end)
      return breath
    },
    finish() {
      const rest = buffer
      buffer = ''
      return rest.trim() ? rest : null
    }
  }
}

/**
 * The hosted voice returns a whole WAV for each request. Start its first request
 * early, then favour complete clauses. Leave the boundary whitespace on the
 * next breath so concatenating the transcript preserves every character.
 */
export function hostedBreaths() {
  let pending = ''
  let first = true
  return (fragment: string, done: boolean): string[] => {
    pending += fragment
    const out: string[] = []
    while (pending.trim()) {
      const cap = first ? 46 : 180
      const phrase = pending.slice(0, cap + 1)
      const minimum = first ? 11 : 18
      const mark = /[.!?。！？,;:，；](?=\s|$)/u.exec(phrase.slice(minimum))
      let end = mark ? minimum + mark.index + 1 : 0
      if (!end && pending.length > cap) {
        // A conjunction is usually a better pause than the end of the window.
        const join = /\s+(?=(?:and|but|so|when|with|for|to|because|while)\s)/iu.exec(phrase.slice(19))
        end = join ? 19 + join.index : phrase.lastIndexOf(' ')
        // Keep long words together. The API accepts at most 320 UTF-16 units.
        if (end < 12) {
          const next = pending.slice(cap).search(/\s/u)
          if (next >= 0) end = cap + next
          else if (pending.length < 320 && !done) break
          else end = pending.length
        }
        if (end > 320) end = /[\uD800-\uDBFF]/.test(pending[319]) ? 319 : 320
      }
      if (!end && !done) break
      if (!end) end = pending.length
      out.push(pending.slice(0, end))
      pending = pending.slice(end)
      first = false
    }
    return out
  }
}
