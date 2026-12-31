// Rank every source before displaying a single cursor. A resting hand can
// intersect the floor indefinitely even while the other hand points at Flat.
export function choosePointer<S, T extends { source: S; priority: number }>(
  current: T | undefined,
  next: T,
  active: S | undefined,
): T {
  if (!current || next.priority > current.priority) return next
  if (next.priority === current.priority && next.source === active) return next
  return current
}

// A hand's aim can move as its fingers open. Keep a deliberate mode selection
// within half a button width, but never infer a speech action from a near miss.
export function releaseAction(pressed: string, hit: string | undefined, missMetres: number) {
  if (pressed === hit) return hit
  if (!hit && (pressed === 'Holo' || pressed === 'Flat') && missMetres <= 0.1) return pressed
  return undefined
}
