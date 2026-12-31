import { useEffect, useMemo, useState } from 'react'
import { useSimpleStore } from '@hexafield/simple-store/react'
import { enterStage, fieldNote, type FieldNote, sceneFor, StageState, type DioramaId, type StoryLine } from '@ci-avatar/core'
import { useIslandConversation } from './useIslandConversation'

export function useWorldStory(id: DioramaId | undefined, waiting: boolean, localOnly = false) {
  const [line, setLine] = useState<StoryLine>()
  const story = useIslandConversation(id, line, localOnly)
  const [paused, setPaused] = useState(() => !!id && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [field, setField] = useState<FieldNote>()
  const [exploring, setExploring] = useState(false)
  const [{ away, carrying, using, placements }] = useSimpleStore(StageState)
  const { leave, complete, exchange, epilogue } = story
  // The existing Move panel, keyboard, tap, voice and typed orders all reach this same director.
  useEffect(() => {
    if (!id || exploring || !(away || carrying || using.length || placements?.size)) return
    leave()
    setPaused(false)
    setExploring(true)
  }, [id, exploring, away, carrying, using, placements, leave])
  useEffect(() => {
    if (!field) return
    const timeout = setTimeout(() => setField(undefined), (field.duration + 2.5) * 1000)
    return () => clearTimeout(timeout)
  }, [field])
  const [replay, setReplay] = useState(0)
  const [audio, setAudio] = useState<AudioContext>()
  const [audioFailed, setAudioFailed] = useState(false)
  useEffect(() => () => { void audio?.close() }, [audio])
  const toggleSound = () => {
    if (audio) return setAudio(undefined)
    setAudioFailed(false)
    try {
      const context = new AudioContext()
      setAudio(context)
      void context.resume().catch(() => {
        if (context.state === 'closed') return
        setAudioFailed(true)
        setAudio(undefined)
      })
    } catch {
      setAudioFailed(true)
    }
  }
  const playback = useMemo(() => id ? {
    exploring, field, paused, replay, audio, waiting, onLine: setLine, exchange,
    onComplete: complete, onEpilogue: epilogue,
    onVoiceFailure: () => { setAudioFailed(true); setAudio(undefined) }
  } : undefined, [id, exploring, field, paused, replay, audio, waiting, exchange, complete, epilogue])
  return {
    ...story, exploring, field, paused, line, playback, toggleSound, audioFailed, sound: !!audio,
    toggle: () => setPaused(value => !value),
    explore: () => {
      leave()
      setPaused(false)
      setExploring(true)
    },
    restart: () => {
      if (!id) return
      leave()
      if (exploring) enterStage(sceneFor(id).stage)
      setField(undefined)
      setExploring(false)
      setPaused(false)
      setReplay(value => value + 1)
    },
    narrate: (words: string) => {
      if (!id || waiting) return false
      const note = fieldNote(id, words)
      if (!note) return false
      leave()
      setExploring(true)
      setPaused(false)
      setField(note)
      return true
    },
    speak: (words: string) => {
      if (!id || !story.joined || exploring) return false
      setPaused(false)
      story.turn(words)
      return true
    },
    participate: () => {
      if (story.joined) return leave()
      if (!audio) toggleSound()
      setPaused(false)
      story.join()
    }
  }
}
