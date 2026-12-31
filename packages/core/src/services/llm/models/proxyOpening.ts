import { MIN_BREATH_LENGTH } from './breathSplit'

/**
 * A proxy event can contain half a word or several sentences. Inspect the
 * accumulated opening, then let the normal breath splitter handle the tail.
 * Bound the scan even for a long reply arriving one character at a time.
 */
export function proxyOpeningEnd(text: string): number {
  const prefix = text.slice(0, 320)
  for (const mark of prefix.matchAll(/[.!?。！？]+|[,;:—–]/gu)) {
    const end = mark.index + mark[0].length
    const before = prefix.slice(0, mark.index)
    if (!before.trim() || before.lastIndexOf('[') > before.lastIndexOf(']')) continue
    if (/[。！？]/u.test(mark[0])) return end
    if (end < text.length && !/\s/u.test(text[end])) continue
    // A model often leads with a short heading and a dash, then streams a
    // long explanation. Speak the heading while that explanation arrives.
    if (/[,;:—–]/u.test(mark[0]) && before.length < MIN_BREATH_LENGTH) continue
    // Only spaced dashes are pauses. A range like 8–10 may still be forming.
    if (/[—–]/u.test(mark[0]) && !/\s$/u.test(before)) continue
    // Confirm whitespace after these marks to keep 10:30 and URLs intact.
    if (end === text.length && /[;:]/u.test(mark[0])) continue
    // Wait one token if a price, a version or a URL might still be forming.
    if (end === text.length && /[.,]/u.test(mark[0]) && /(?:\d|(?:https?:\/\/|www\.)\S*)$/iu.test(before)) continue
    if (mark[0] === '.' && /(?:^\s*\d+|\b(?:Mr|Mrs|Ms|Dr|St|Prof|e\.g|i\.e|[A-Z]))$/iu.test(before)) continue
    return end
  }
  // At the speech input limit, take a word boundary. Keep a single long
  // word intact, including any surrogate pairs that straddle the limit.
  if (text.length > prefix.length) {
    const space = prefix.lastIndexOf(' ')
    if (space > 0 && prefix.slice(0, space).trim()) return space
    if (prefix.trim() && /\s/u.test(text[text.length - 1])) return text.length - 1
  }
  return 0
}
