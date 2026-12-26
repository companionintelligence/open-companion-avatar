import { useEffect, useState } from 'react'

/** Include tablets with a mouse or trackpad, regardless of viewport width. */
export function useTouchscreen() {
  const [query] = useState(() => window.matchMedia('(any-pointer: coarse)'))
  const [enabled, enable] = useState(() => query.matches || navigator.maxTouchPoints > 0)
  useEffect(() => {
    const change = () => enable(query.matches || navigator.maxTouchPoints > 0)
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [query])
  return enabled
}
