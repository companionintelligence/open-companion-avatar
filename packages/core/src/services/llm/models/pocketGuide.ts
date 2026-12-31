// Local context is bounded and comes from the shipped guide, never a camera,
// personal memory, room mesh or additional service.
const facts = [
  [
    /\b(flopp(y|ies)|diskette|diskettes)\b/i,
    'A floppy disk stored documents, games and programs. A common 3.5-inch disk held 1.44 MB. It had a flexible magnetic disk in a square plastic case with a sliding metal shutter. It was too small for a typical movie.'
  ],
  [
    /\b(punch(ed)? cards?|keypunch)\b/i,
    'Holes punched in the columns of paper cards encoded data or instructions. A card reader read the deck in order.'
  ],
  [
    /\b(tapes?|reels?)\b/i,
    'A tape drive reads magnetic tape sequentially. To reach a later record it winds past earlier ones.'
  ],
  [
    /\b(xerox alto|alto computer)\b/i,
    'The Xerox Alto was a 1973 computer with a mouse, windows and a page-shaped screen.'
  ]
] as const

export function pocketGuide(name: string, question: string, past: readonly { q: string }[]) {
  let note = ''
  for (const line of [
    question,
    ...past
      .slice(-3)
      .reverse()
      .map((p) => p.q)
  ]) {
    note = facts.find(([pattern]) => pattern.test(line))?.[1] ?? ''
    if (note) break
  }
  const identity =
    name
      .replace(/[^\p{L}\p{M} '-]/gu, '')
      .trim()
      .slice(0, 45) || 'the guide'
  return [
    'You are ' +
      identity +
      ', a local AI guide. Answer briefly and accurately. Say when unsure. You cannot see the visitor, access private data or take actions.',
    note && 'Use only the following facts for this exhibit. Quote one short matching sentence. ' + note
  ]
    .filter(Boolean)
    .join(' ')
}
