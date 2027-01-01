import type { LocusId } from '../../components/gallery/locusScenes'
import { locusVoice } from './locusVoice'
import type { TTSConfig } from '../tts/ttsConfig'
import { DEFAULT_VITS_VOICE } from '../tts/vitsVoice'
import { AvatarOptions } from '../../components/scene/avatar/AvatarOptions'
import { characterFor, type Character } from './characters'

// A voice for the default avatar in rooms without a host. This does not assign a host
// to those rooms or override the visitor's choice of avatar.
export const greg: Character = {
  id: 'greg',
  source: AvatarOptions.Greg,
  name: 'Greg',
  role: 'Gallery companion',
  about: 'a guide to the gallery',
  voice: { kokoro: 'am_echo', gender: 'male', accent: 'en-US' }
}

export function sceneVoice(
  settings: TTSConfig, avatar: string, host: string | undefined, scripted: boolean, locus?: LocusId
) {
  if (locus) {
    const person = avatar === greg.source ? greg : characterFor(avatar)
    const base = castVoice(settings, person, false)
    // castVoice returns the original settings for an explicit speaker or an unsupported engine.
    if (person && base === settings) return settings
    return locusVoice(base, avatar, person?.id)
  }
  if (!host && scripted && settings.mode === 'browser' && avatar === greg.source)
    return castVoice(settings, greg, true)
  const character = characterFor(avatar)
  return castVoice(settings, character, scripted && !!character && character === characterFor(host))
}

/** Voices like the cast's, in the engines that have others. Pocket TTS does not say where its men come from. */
const PIPER = {
  female: { 'en-US': 'en_US-kristin-medium', 'en-GB': 'en_GB-cori-medium' },
  male: { 'en-US': DEFAULT_VITS_VOICE, 'en-GB': 'en_GB-alan-medium' }
}
const POCKET = {
  female: { 'en-US': 'cosette', 'en-GB': 'fantine' },
  male: { 'en-US': 'marius', 'en-GB': 'marius' }
}

/**
 * The voice settings a character speaks with. A voice the person chose always wins, then comes the character's own,
 * then the engine's default. A speech server of another kind chooses for itself: it may know none of these names.
 *
 * `scripted` is whether every word is written in advance. Only then do recordings play: a character whose set phrases
 * were recorded and whose live replies came from the device would speak in two voices.
 */
export function castVoice(
  settings: TTSConfig,
  character: Character | undefined,
  scripted: boolean
): TTSConfig {
  const { mode, pocketTts } = settings
  if (!character || (mode === 'pocket' ? pocketTts?.voice : settings.voice)) return settings
  const { kokoro, gender, accent, profile } = character.voice
  if (mode === 'browser')
    return { ...settings, voice: gender, accent, profile, recordings: scripted ? character.id : undefined }
  if (mode === 'headtts') return { ...settings, kokoro, profile }
  if (mode === 'local') return { ...settings, voice: PIPER[gender][accent], profile }
  if (mode === 'pocket' && pocketTts)
    return { ...settings, profile, pocketTts: { ...pocketTts, voice: POCKET[gender][accent] } }
  return settings
}
