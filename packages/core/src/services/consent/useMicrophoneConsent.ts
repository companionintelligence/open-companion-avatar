import { useCallback, useLayoutEffect, useRef } from 'react'
import { AppConfigState, useAppConfig } from '../../app/appConfig'
import { useConversationOwner } from '../account/useConversationOwner'
import { askConsent, askedByIOS, consentApplies, hasConsent, useVoiceBlocked, voiceDestination } from './remoteConsent'

/** Permission to share audio can persist. A request to start listening belongs
 * only to the current visitor, foreground page and chosen recognizer. */
export function useMicrophoneConsent(remote: boolean, stopListening: () => void, offline = false) {
  const pending = useRef<AbortController | null>(null)
  const { microphone } = useAppConfig()
  const needsConsent = useVoiceBlocked(remote)
  const blocked = !offline && needsConsent
  const lastOffline = useRef(offline)
  const destinationId = voiceDestination(remote)?.id

  const cancelVoiceConsent = useCallback(() => {
    pending.current?.abort()
    pending.current = null
  }, [])

  const disarm = useCallback(() => {
    cancelVoiceConsent()
    if (!AppConfigState.get().microphone) return
    stopListening()
    AppConfigState.set((state) => ({ ...state, microphone: false }))
  }, [cancelVoiceConsent, stopListening])

  useConversationOwner(disarm)
  useLayoutEffect(() => {
    if (lastOffline.current !== offline) disarm()
    lastOffline.current = offline
    const hide = () => { if (document.hidden) disarm() }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', disarm)
    hide()
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', disarm)
      cancelVoiceConsent()
    }
  }, [cancelVoiceConsent, disarm, remote, destinationId, offline])
  useLayoutEffect(() => {
    if (blocked && microphone) disarm()
  }, [blocked, microphone, disarm])

  const withVoiceConsent = useCallback((turnOn: () => void) => {
    cancelVoiceConsent()
    if (document.hidden) return
    if (offline || !consentApplies()) return turnOn()
    const controller = new AbortController()
    pending.current = controller
    const destination = voiceDestination(remote)
    void askConsent(destination, 'audio', controller.signal).then((allowed) => {
      if (pending.current !== controller) return
      pending.current = null
      if (!allowed || document.hidden || destination?.id !== voiceDestination(remote)?.id) return
      if (!destination || askedByIOS(destination.id) || hasConsent(destination.id, 'audio')) turnOn()
    })
  }, [cancelVoiceConsent, remote, offline])

  return { withVoiceConsent, cancelVoiceConsent }
}
