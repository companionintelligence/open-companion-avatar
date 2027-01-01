import { exchanges, keepsakes, maxTurns, type Exchange, type Keepsakes } from '../../components/scene/environment/locus/dialogue'

const capacity = 24
export type Notebook = Keepsakes & { version: 2; recent: Exchange[] }
export const blank = (): Notebook => ({ version: 2, notes: [], recent: [] })

// Keep visitor statements in their own words. Generated dialogue and questions
// are never mined for facts. Amendments about the same subject supersede it.
const fact = /^(?:remember (?:that )?|my .+? (?:is|are|was) |call me |i(?:’m| am|'m) |i (?:love|prefer|like|enjoy|hate|dislike|chose|choose|picked|want|always|never|don’t like|don't like) |next time[ ,]|let[’']s |we (?:agreed|decided|should) |save me |use |call (?:it|the) )/i
const plan = /^(?:next time|let[’']s|we (?:agreed|decided|should)|remember to)\b/i
const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])

function subject(note: string) {
  const lower = note.toLowerCase().replace(/^remember (?:that )?/, '')
  if (plan.test(note)) return 'plan'
  if (/^(call me |my name is |i am called )/.test(lower)) return 'name'
  if (/\bnickname\b/.test(lower)) return 'nickname'
  if (/\b(cup|mug)\b/.test(lower)) return 'mug'
  const mine = lower.match(/^my (.+?) (?:is|are|was) /)
  if (mine) return 'my ' + mine[1]
  return lower.replace(/^i (?:really )?(?:love|prefer|like|enjoy|hate|dislike|don’t like|don't like) /, '')
}

function record(notes: string[], visitor: string) {
  for (const piece of visitor.match(/[^.?!\n]+[.?!]?/g) ?? []) {
    const phrase = piece.trim()
    if (phrase.endsWith('?') || !fact.test(phrase)) continue
    const note = phrase.replace(/[.!]$/, '').replace(/,? instead of .+?(?= for (?:my|our|the) |$)/i, '').trim()
    if (!note || note.length > 160) continue
    notes = [...notes.filter(other => subject(other) !== subject(note)), note].slice(-capacity)
  }
  return notes
}

export function rememberExchange(book: Notebook, pair: Exchange): Notebook {
  return { ...book, notes: record(book.notes, pair.visitor), recent: [...book.recent, pair].slice(-maxTurns) }
}

export function readBook(raw: string | null): Notebook {
  if (!raw) return blank()
  try {
    const data = JSON.parse(raw)
    const recent = (exchanges(data) ? data : data?.recent)
    if (!exchanges(recent)) return blank()
    const pairs = recent.map(({ visitor, guide }) => ({ visitor, guide }))
    if (Array.isArray(data)) return pairs.reduce(rememberExchange, blank())
    if (data.version === 2 && keepsakes(data, capacity)) {
      const { view, signal, notes } = data
      return { version: 2, view, signal, notes, recent: pairs }
    }
  } catch { /* Treat a damaged save as a fresh start. */ }
  return blank()
}

export function recallFor(book: Notebook, text: string): Keepsakes | undefined {
  const { view, signal } = book
  // A visitor's preferences need not accompany a question about the scenery.
  const query = [...words(text)].filter(w => !/^(?:the|and|for|are|was|what|that|this|how|let|our|can|you|your|with|from|would|have|did|should|when|they|which|about|there|please|could)$/.test(w))
  const resume = /\b(?:remember|remind|recall|last time|last visit|leave off|left off|our plan|did (?:i|we)|about me|my |who am i|call me)\b/i.test(text)
  const selected = book.notes.map((note, index) => {
    const topic = words(subject(note))
    const terms = words(note)
    let score = resume ? (plan.test(note) ? 2 : 1) : 0
    if (query.some(word => terms.has(word))) score += 4
    if (query.some(word => topic.has(word))) score += 2
    return { note, index, score }
  }).filter(n => n.score).sort((a, b) => b.score - a.score || b.index - a.index)
    .slice(0, 4).sort((a, b) => a.index - b.index)
  return view || signal || selected.length ? { view, signal, notes: selected.map(n => n.note) } : undefined
}
