import { castScope } from './continuity'
import { initialPlans, catchUp, newLife, periodAt, validLife, type Life, type Past } from '@ci-avatar/core'

export const lifeKey = (id: string) => 'ci.scene.life.1.' + castScope(id)
const transient = new Map<string, Life>()
export function hasLife(id: string) {
  if (transient.has(lifeKey(id))) return true
  try {
    return !!localStorage.getItem(lifeKey(id))
  } catch {
    return false
  }
}

export function keepLife(id: string, life?: Life) {
  try {
    if (life) localStorage.setItem(lifeKey(id), JSON.stringify(life))
    else localStorage.removeItem(lifeKey(id))
    transient.delete(lifeKey(id))
  } catch {
    if (life) transient.set(lifeKey(id), life)
    else transient.delete(lifeKey(id))
  }
}

export function readLife(id: string, past: Past, now = new Date()): Life {
  const period = periodAt(now)
  let existing = transient.get(lifeKey(id))
  if (!existing) {
    try {
      const raw = JSON.parse(localStorage.getItem(lifeKey(id)) ?? 'null')
      if (validLife(raw)) existing = raw
    } catch {
      /* Blocked storage or an invalid save. */
    }
  }
  if (!existing) return newLife(period, past)
  return catchUp(existing.plans ? existing : { ...existing, plans: initialPlans() }, period, id)
}
