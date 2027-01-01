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
      const boundary = cut && !/[.\d:/]$/u.test(cut) && !cut.includes('[') ? cut.length : 0
      let end = stop && boundary ? Math.min(stop, boundary) : stop || boundary
      if (!end && !done) break
      if (!end) end = text.length
      const breath = text.slice(0, end)
      out.push(breath)
      text = text.slice(end)
      count++
      words = count === 1 ? (breath.trim().split(/\s+/u).length <= 2 ? 3 : 4) : 10
    }
    return out
  }
}
