import { useSyncExternalStore } from 'react'

const watch = (changed: () => void) => {
  document.addEventListener('visibilitychange', changed)
  return () => document.removeEventListener('visibilitychange', changed)
}

/** Whether nobody sees the page: another tab is in front, its window is minimized, or a phone shows another app. */
export const usePageHidden = () =>
  useSyncExternalStore(
    watch,
    () => document.hidden,
    () => false
  )
