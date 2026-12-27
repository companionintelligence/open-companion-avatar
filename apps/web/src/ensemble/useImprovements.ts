import { useEffect, useState } from 'react'
import { hasLife, keepLife, lifeKey, readLife } from './daybook'
import { onOutcomes, outcomes } from './outcomes'
import type { Life } from '@ci-avatar/core'

// Re-enter a previously visited world with its fixtures already in place,
// even before starting a chat. A fresh scene or Forget creates no new save.
export function useImprovements(id: string | undefined, live?: Life) {
  const [saved, setSaved] = useState<readonly number[]>()
  const active = !!live
  useEffect(() => {
    if (!id || active) return
    const check = () => {
      if (document.hidden) return
      if (!hasLife(id)) {
        setSaved(undefined)
        return
      }
      const life = readLife(id, outcomes(id))
      keepLife(id, life)
      const finishes = life.plans?.built
      setSaved((old) => (old?.join() === finishes?.join() ? old : finishes))
    }
    const storage = (e: StorageEvent) => {
      if (!e.key || e.key === lifeKey(id)) check()
    }
    check()
    const timer = window.setInterval(check, 60000)
    const unsubscribe = onOutcomes(id, check)
    window.addEventListener('storage', storage)
    document.addEventListener('visibilitychange', check)
    return () => {
      unsubscribe()
      clearInterval(timer)
      window.removeEventListener('storage', storage)
      document.removeEventListener('visibilitychange', check)
    }
  }, [id, active])
  return live ? live.plans?.built : saved
}
