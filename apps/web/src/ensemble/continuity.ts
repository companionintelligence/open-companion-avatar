import {
  conversationOwner,
  beginning,
  keepTurns,
  recall,
  validProgress,
  type Memory,
  type Progress
} from '@ci-avatar/core'

// The anonymous profile preserves existing keys. Never include the owner in an AI packet.
export function castScope(id: string) {
  const owner = conversationOwner()
  return owner === null ? id : JSON.stringify([id, owner])
}

const key = (id: string) => 'ci.scene.continuity.1.' + castScope(id)
const journal = (id: string) => 'ci.scene.journey.1.' + castScope(id)
const lifetime = 30 * 24 * 60 * 60 * 1000

// Keep the small, visitor-authored facts separate from dialogue and gatherings.
type Snapshot = { progress: Progress; notes: Memory['notes']; guestNotes: Memory['notes'] }
export type Continuity = Snapshot & { expires: number; revision: string }

function notes(value: unknown): value is Memory['notes'] {
  return Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === 'string' && n.length <= 240)
}

function chapter(p: Progress) {
  if (!validProgress(p)) return
  const { step, choice, resolution, plan, guest, away } = p
  return { step, choice, resolution, plan, guest, away }
}

export function readContinuity(id: string): Continuity | undefined {
  try {
    const raw = localStorage.getItem(key(id))
    if (!raw) return
    const value: Continuity = JSON.parse(raw)
    const progress = chapter(value?.progress)
    if (
      progress &&
      Number.isSafeInteger(value.expires) &&
      value.expires > Date.now() &&
      value.expires <= Date.now() + lifetime &&
      typeof value.revision === 'string' &&
      notes(value.notes) &&
      notes(value.guestNotes)
    ) {
      return {
        progress,
        notes: value.notes,
        guestNotes: value.guestNotes,
        expires: value.expires,
        revision: value.revision
      }
    }
  } catch {
    // No usable save. Corrupt or expired entries must never reach an inference request.
  }
  clearContinuity(id)
}

function dropSession(id: string) {
  keepTurns(castScope(id))
  keepTurns(castScope(id) + '.guest')
  try {
    sessionStorage.removeItem(key(id))
    sessionStorage.removeItem(journal(id))
  } catch {
    /* private window */
  }
}

export function clearContinuity(id: string) {
  try {
    localStorage.removeItem(key(id))
    dropSession(id)
    return true
  } catch {
    return false
  }
}

// A stale tab cannot recreate an expired save or silently replace another tab’s story.
export function saveContinuity(id: string, current: Continuity | undefined, data: Snapshot) {
  if (readContinuity(id)?.revision !== current?.revision) return
  const progress = chapter(data.progress)
  if (!progress || !notes(data.notes) || !notes(data.guestNotes)) return
  const snapshot = { progress, notes: data.notes, guestNotes: data.guestNotes }
  if (
    current &&
    JSON.stringify(progress) === JSON.stringify(current.progress) &&
    current.notes.every((note, i) => note === data.notes[i]) &&
    current.guestNotes.every((note, i) => note === data.guestNotes[i])
  )
    return current
  try {
    const saved = { ...snapshot, expires: Date.now() + lifetime, revision: crypto.randomUUID() }
    localStorage.setItem(key(id), JSON.stringify(saved))
    mark(id, saved)
    return saved
  } catch {
    return
  }
}

function mark(id: string, saved: Continuity) {
  try {
    sessionStorage.setItem(key(id), saved.revision)
  } catch {
    /* the checkpoint remains usable without session storage */
  }
}

// Choosing a tab-only visit leaves the separate browser save untouched. Clear
// any previously linked tab transcript before accepting a different scope.
export function openContinuity(id: string, enabled: boolean) {
  const saved = enabled ? readContinuity(id) : undefined
  try {
    const previous = sessionStorage.getItem(key(id)) ?? undefined
    if (previous !== saved?.revision) dropSession(id)
  } catch {
    /* no local transcript */
  }
  if (saved) mark(id, saved)
  return saved
}

export function tabProgress(id: string) {
  try {
    return chapter(JSON.parse(sessionStorage.getItem(journal(id)) ?? 'null')) ?? beginning()
  } catch {
    return beginning()
  }
}

export function setContinuity(id: string, enabled: boolean) {
  if (!enabled) return true
  const saved = openContinuity(id, true)
  return (
    !!saved ||
    !!saveContinuity(id, undefined, {
      progress: tabProgress(id),
      notes: recall(castScope(id)).notes,
      guestNotes: recall(castScope(id) + '.guest').notes
    })
  )
}
