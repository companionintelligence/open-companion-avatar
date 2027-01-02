import { useCallback, useLayoutEffect } from 'react'
import { useSimpleStore } from '@hexafield/simple-store/react'
import {
  LocusLive, conversationOwner, guideKey, isNativeShell, knownGuide, onStageEvent,
  useConversationOwner, type LocusChat, type SceneSpec
} from '@ci-avatar/core'
import { hosted } from './ensemble/inference'

export type Guide = {
  id: NonNullable<SceneSpec['locus']>
  model: string
  key: string
  session?: LocusChat
  change: (session?: LocusChat) => void
}

// Entering passthrough, changing providers or speakers and switching accounts
// all end consent. A return to this scene needs a fresh decision on the page.
export function useLocusConversation(
  id: SceneSpec['locus'], model: string,
  { stopSpeaking, clearAllMessages, clearLLMHistory }: {
    stopSpeaking: () => void; clearAllMessages: () => void; clearLLMHistory: () => void
  }
): Guide | undefined {
  const [{ session }] = useSimpleStore(LocusLive)
  const available = id && hosted(null) && !isNativeShell() && knownGuide(model)
  const key = id && available ? guideKey(id, model, conversationOwner()) : undefined
  const change = useCallback((next?: LocusChat) => {
    stopSpeaking()
    clearAllMessages()
    clearLLMHistory()
    LocusLive.set({ session: next })
  }, [stopSpeaking, clearAllMessages, clearLLMHistory])
  useConversationOwner(() => LocusLive.set({}))
  useLayoutEffect(() => {
    if (!session) return
    if (session.key !== key || session.model !== model) {
      change()
      return
    }
    const stopListening = onStageEvent(event => {
      if (event.type === 'say') session.hear(event.line)
    })
    const end = () => change()
    const storage = (event: StorageEvent) => {
      if (session.remember && (event.key === key || event.key === null)) end()
    }
    window.addEventListener('pagehide', end)
    window.addEventListener('storage', storage)
    return () => {
      stopListening()
      window.removeEventListener('pagehide', end)
      window.removeEventListener('storage', storage)
    }
  }, [change, key, model, session])
  useLayoutEffect(() => () => LocusLive.set({}), [])
  return id && key ? { id, model, key, change, session } : undefined
}
