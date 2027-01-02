import { proxyOpeningEnd } from './proxyOpening'

/**
 * Start synthesis at a short, complete phrase and give the next job a similar
 * length. Long follow-ups after a two-word greeting can starve playback.
 * Preserve spacing for the transcript, including the final unterminated tail.
 */
export function spokenOpening() {
  let text = ''
  let count = 0
  let words = 3
  return (fragment: string, done: boolean) => {
    text += fragment
    const out: string[] = []
    while (text.trim()) {
      const stop = proxyOpeningEnd(text)
      const matches = text.slice(0, 321).matchAll(/\S+(?=\s)/gu)
      let n = 0, cut = ''
      for (const word of matches) {
        if (++n !== words) continue
        cut = text.slice(0, word.index + word[0].length)
        break
      }
      let boundary = cut && !/[.\d:/]$/u.test(cut) && !cut.includes('[') ? cut.length : 0
      // The numeric part of a room name can arrive in a later event. Leave
      // punctuation and decimal boundaries to proxyOpeningEnd.
      if (boundary && /\bbay$/iu.test(cut)) {
        const rest = text.slice(boundary)
        if (/^\s*(?:\d|$)/u.test(rest)) {
          const number = /^\s+\d+(?=\s)/u.exec(rest)
          boundary = number ? boundary + number[0].length : 0
        }
      }
      let end = stop && boundary ? Math.min(stop, boundary) : stop || boundary
      if (!end && !done) break
      if (!end) end = text.length
      const breath = text.slice(0, end)
      out.push(breath)
      text = text.slice(end)
      count++
      // One-word exclamations give the synthesizer very little runway.
      words = count === 1 ? Math.min(4, breath.trim().split(/\s+/u).length + 1) : 10
    }
    return out
  }
}
