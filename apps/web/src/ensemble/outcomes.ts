import { castScope } from './continuity'
import { keepLife, readLife } from './daybook'
import { reflectDecision, validPast, type Past, type Decision, type Outcome } from '@ci-avatar/core'

const key = (id: string) => 'ci.scene.outcomes.1.' + castScope(id)
const fallback = new Map<string, Past>()
const updates = new EventTarget()
export function onOutcomes(id: string, listener: () => void) {
  updates.addEventListener(id, listener)
  return () => updates.removeEventListener(id, listener)
}

// Dialogue, names and visitor notes never enter this store. Separate the
// latest completed choices from the current playthrough's session checkpoint.
export function outcomes(id: string): Past {
  const transient = fallback.get(key(id))
  if (transient) return transient
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key(id)) ?? 'null')
    if (validPast(data)) return data
  } catch {
    /* storage may be blocked */
  }
  return {}
}
function write(id: string, past?: Past) {
  try {
    if (past) localStorage.setItem(key(id), JSON.stringify(past))
    else localStorage.removeItem(key(id))
    fallback.delete(key(id))
  } catch {
    fallback.set(key(id), past ?? {})
  }
  updates.dispatchEvent(new Event(id))
}
export function saveDecision(id: string, kind: Outcome, choice: Decision) {
  const past = outcomes(id)
  if (past[kind] !== choice) keepLife(id, reflectDecision(readLife(id, past), kind, choice))
  write(id, { ...past, [kind]: choice, latest: kind })
}
export function clearDecisions(id: string) {
  keepLife(id)
  try {
    const base = 'ci.scene.touch.1.' + id
    sessionStorage.removeItem(base)
    sessionStorage.removeItem(base + '.outing')
  } catch {
    /* no checkpoint */
  }
  write(id)
}
