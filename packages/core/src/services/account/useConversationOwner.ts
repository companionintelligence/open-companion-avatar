import { useLayoutEffect, useRef, useState } from 'react'
import { portalAccountSession } from './portalAccountSession'

export function conversationOwner() {
  const { status, profile } = portalAccountSession.getSnapshot()
  return status === 'signedIn'
    ? JSON.stringify([profile?.subject, portalAccountSession.memoryAudience()])
    : null
}

/**
 * End a visitor's work on the exact account transition. Reading only the final React snapshot could
 * miss a rapid sign-out and back in, while clearing on token renewal would discard a visitor's work.
 */
export function useConversationOwner(onChange: () => void) {
  const [initialOwner] = useState(conversationOwner)
  const current = useRef(initialOwner)
  const reset = useRef(onChange)
  useLayoutEffect(() => {
    reset.current = onChange
  }, [onChange])
  useLayoutEffect(() => {
    const check = () => {
      const next = conversationOwner()
      if (next === current.current) return
      current.current = next
      reset.current()
    }
    const unsubscribe = portalAccountSession.subscribe(check)
    check()
    return unsubscribe
  }, [])
}
