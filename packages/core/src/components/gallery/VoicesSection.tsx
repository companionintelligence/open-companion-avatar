import { useSimpleStore } from '@hexafield/simple-store/react'
import { Play, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { CAST, characterFor, type Character } from '../../services/characters'
import { ConversationStatusState } from '../../services/conversation/conversationStatus'
import { sentencesOf } from '../../services/stage'
import { resumeAudioGraph } from '../../services/tts/audioGraph'
import { hasDeviceVoices } from '../../services/tts/deviceVoice'
import type { TTSConfig } from '../../services/tts/ttsConfig'
import { ANIMAL_CHARACTERS } from '../scene/avatar/animalCatalog'
import { AvatarState } from '../scene/avatar/avatarState'
import type { GalleryProps } from './Gallery'
import { lineOf } from './galleryContent'
import { playVoice, recordingsOf } from './playVoice'

const voices = [...CAST, ...ANIMAL_CHARACTERS]
const accents = { 'en-GB': 'British English', 'en-US': 'American English' }

/** What the avatar speaks with now, in words. */
const voiceNow = ({ mode, voice }: TTSConfig, recorded: boolean) => {
  if (mode === 'local') return 'a voice made on this device'
  if (mode !== 'browser') return 'the voice of your speech server'
  if (!hasDeviceVoices())
    return recorded
      ? 'a recorded voice, in recorded lines only'
      : 'no voice, as this app can’t use those of this device'
  if (recorded) return 'a recorded voice'
  return ['', 'male', 'female'].includes(voice) ? 'this device’s own voice' : 'the voice chosen in Settings'
}

export function VoicesSection({ name, voice, agent }: GalleryProps) {
  const [{ selectedModel }] = useSimpleStore(AvatarState)
  const [{ status }] = useSimpleStore(ConversationStatusState)
  const [playing, setPlaying] = useState<string>()
  const stop = useRef<() => void>(undefined)
  useEffect(() => () => stop.current?.(), [])
  // The avatar may be asked something meanwhile, and two voices at once are hard to follow.
  useEffect(() => {
    if (status === 'thinking' || status === 'speaking') stop.current?.()
  }, [status])

  const shown = characterFor(selectedModel)
  const recorded = Boolean(shown && voice.recordings && recordingsOf(voice.recordings, lineOf(shown)))
  const speaking = (character: Character) =>
    character === shown ? status === 'speaking' : playing === character.id
  // Only the avatar itself speaks through a server. The others are recorded, or need a voice of the device.
  const audible = (character: Character) =>
    hasDeviceVoices() ||
    (character === shown ? voice.mode !== 'browser' || recorded : Boolean(recordingsOf(character.id, lineOf(character))))

  const hear = (character: Character) => {
    const silence = speaking(character)
    stop.current?.()
    agent.actions.stopSpeaking()
    if (silence) return
    const line = lineOf(character)
    if (character === shown) {
      // Whoever is on screen says it themselves, so that their lips move. A phone needs the tap to let sound out.
      void resumeAudioGraph().catch(() => {})
      for (const sentence of sentencesOf(line)) void agent.actions.speak(sentence)
      return
    }
    setPlaying(character.id)
    stop.current = playVoice(character, line, () => setPlaying(undefined))
  }

  return (
    <>
      <p>
        {name ?? 'The avatar'} speaks with {voiceNow(voice, recorded)}. To choose another, open Controls, then
        Settings.
      </p>
      <ul className="gallery-voices">
        {voices.map((character) => (
          <li key={character.id}>
            <button
              type="button"
              aria-label={`${speaking(character) ? 'Stop' : 'Hear'} ${character.name}`}
              disabled={!audible(character)}
              onClick={() => hear(character)}
            >
              {speaking(character) ? (
                <Square size={14} fill="currentColor" aria-hidden />
              ) : (
                <Play size={16} aria-hidden />
              )}
            </button>
            <div>
              <strong>{character.name}</strong>
              <small>
                {accents[character.voice.accent]}
                {audible(character)
                  ? hasDeviceVoices() && !recordingsOf(character.id, lineOf(character)) && ', in a voice of this device'
                  : ', which can’t be heard here'}
              </small>
              <p>“{lineOf(character)}”</p>
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}
