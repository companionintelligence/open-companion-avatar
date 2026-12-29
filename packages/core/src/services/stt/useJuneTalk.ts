import { useSimpleStore } from '@hexafield/simple-store/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AvatarState } from '../../components/scene/avatar/avatarState'
import { useConversationOwner } from '../account/useConversationOwner'
import { characterName } from '../characters'
import { askConsent, consentApplies, hasConsent, useVoiceBlocked, voiceDestination } from '../consent/remoteConsent'
import { getAudioGraph } from '../tts/audioGraph'
import { beginTurn } from '../telemetry/latency'
import type { AgentService } from '../useAgent'
import { transcribeRemote } from './remoteStt'
import { loadMicrophone, RATE, voicePCM } from './localPcm'

export { voicePCM } from './localPcm'

type PendingTalk = { controller: AbortController; send?: () => void }
type Stage = 'idle' | 'opening' | 'recording' | 'sending'
export interface JuneTalk {
  label: string
  stage: Stage
  error?: string
  toggle: () => void
  cancel: () => void
  stopSpeaking?: () => void
}

/** One explicit utterance. No VAD startup or endpointing delay, and no microphone between turns. */
export function useJuneTalk(enabled: boolean, agent: AgentService, pcm16 = false): JuneTalk | undefined {
  const [{ selectedModel }] = useSimpleStore(AvatarState)
  const [stage, setStage] = useState<Stage>('idle')
  const [error, setError] = useState<string>()
  const active = useRef<PendingTalk | null>(null)
  const blocked = useVoiceBlocked(true)
  const cancel = useCallback(() => {
    active.current?.controller.abort()
    active.current = null
    setStage('idle')
  }, [])
  useConversationOwner(() => {
    cancel()
    setError(undefined)
  })
  const { messages } = agent.state
  // What the visitor types takes the place of what they were saying. A line of the avatar's own, on a walk or a
  // tour, does not, and is not spoken into the recording either.
  const lastAsked = messages.filter((id) => agent.services.conversation.actions.getMessagebyId(id)?.isUser).at(-1)
  const lastMessage = messages.at(-1)
  const { stopSpeaking } = agent.actions
  useEffect(() => {
    if (active.current?.send) stopSpeaking()
  }, [lastMessage, stopSpeaking])
  useEffect(() => {
    if (!enabled) return
    const hide = () => { if (document.hidden) cancel() }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', cancel)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', cancel)
      cancel()
    }
  }, [cancel, enabled, lastAsked])
  useEffect(() => {
    if (blocked && stage !== 'opening') cancel()
  }, [blocked, stage, cancel])

  const toggle = async () => {
    if (active.current) {
      if (active.current.send) active.current.send()
      else cancel()
      return
    }
    if (!enabled || document.hidden) return
    const request: PendingTalk = { controller: new AbortController() }
    active.current = request
    const { signal } = request.controller
    setError(undefined)
    setStage('opening')
    // A browser prompt, audio unlock or worklet download can remain pending
    // indefinitely. A late grant belongs only to this attempt, never a retry.
    const opening = setTimeout(() => {
      if (active.current !== request) return
      cancel()
      setError('Microphone startup timed out. Tap to try again.')
    }, 20_000)
    signal.addEventListener('abort', () => clearTimeout(opening), { once: true })
    try {
      const graph = getAudioGraph()
      if (!graph?.context.audioWorklet || !navigator.mediaDevices?.getUserMedia)
        throw new Error('Use HTTPS or localhost for microphone access')
      const { context } = graph
      await context.resume()
      if (signal.aborted || document.hidden) return
      const destination = voiceDestination(true)
      const allowed = () => !signal.aborted && !document.hidden &&
        destination?.id === voiceDestination(true)?.id &&
        (!consentApplies() || !destination || hasConsent(destination.id, 'audio'))
      if (consentApplies() && !(await askConsent(destination, 'audio', signal))) return
      if (!allowed()) return
      await loadMicrophone(context)
      if (!allowed()) return
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, autoGainControl: true, noiseSuppression: true }
      })
      const release = () => stream.getTracks().forEach((track) => track.stop())
      if (!allowed()) return release()
      clearTimeout(opening)
      signal.addEventListener('abort', release, { once: true })
      stopSpeaking()
      const mic = context.createMediaStreamSource(stream)
      const input = new AudioWorkletNode(context, 'june-microphone')
      const frames: Float32Array[] = []
      input.port.onmessage = ({ data }) => frames.push(data)
      for (const track of stream.getTracks()) track.addEventListener('ended', cancel, { signal })
      mic.connect(input).connect(context.destination)
      // The capture finalizer owns the stream from here, including cancellation.
      signal.removeEventListener('abort', release)
      const done = await new Promise<boolean>((resolve) => {
        const finish = (send: boolean) => {
          clearTimeout(timer)
          request.send = undefined
          mic.disconnect()
          input.disconnect()
          input.port.close()
          release()
          resolve(send)
        }
        const timer = setTimeout(() => {
          setError('Recording discarded after 20 seconds. Try a shorter question.')
          finish(false)
        }, 20_000)
        request.send = () => finish(true)
        signal.addEventListener('abort', () => { if (request.send) finish(false) }, { once: true })
        setStage('recording')
      })
      if (!done || !allowed()) return
      beginTurn()
      setStage('sending')
      const pcm = await voicePCM(frames, context.sampleRate)
      if (!allowed()) return
      const result = await transcribeRemote(pcm, RATE, { signal, url: '/api/stt', pcm16 })
      if (!allowed()) return
      if (!result.ok) throw new Error('Transcription failed. Check the connection.')
      if (!result.text) throw new Error('No speech heard. Please try again.')
      agent.actions.submitMessage(result.text, 'voice')
    } catch (reason) {
      if (!signal.aborted) setError(reason instanceof Error ? reason.message : 'Microphone unavailable')
    } finally {
      if (active.current === request) cancel()
    }
  }

  if (!enabled) return undefined
  const name = characterName(selectedModel)
  const label = { idle: name ? `Talk to ${name}` : 'Talk', opening: 'Cancel mic', recording: 'Send voice', sending: 'Cancel send' }[stage]
  return { stage, label, toggle, cancel, error, stopSpeaking }
}
