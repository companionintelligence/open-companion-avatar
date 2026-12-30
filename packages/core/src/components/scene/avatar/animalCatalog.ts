import type { Character } from '../../../services/characters/characters'

export type AnimalId = 'maine-coon' | 'labrador-retriever' | 'alpaca'

/**
 * Animal guides have their own skeletons and authored clips. Keep them out of the
 * humanoid retargeting list and match only reviewed local assets, never a URL suffix.
 * The Studio asset index also reads these records without loading a renderer.
 */
export const ANIMAL_CHARACTERS: readonly (Character & { id: AnimalId })[] = [
  {
    id: 'maine-coon',
    source: '/assets/avatars/maine-coon-cat-rigged.glb',
    name: 'Maine Coon',
    role: 'Curious cat',
    about: 'a curious cat who explores the room from paw height',
    dialogue: {
      direction: 'notice one small detail a cat might hear, sniff or chase.',
      example: 'That little rustle under the desk. Did you hear it too?'
    },
    voice: { kokoro: 'bf_emma', gender: 'female', accent: 'en-GB' }
  },
  {
    id: 'labrador-retriever',
    source: '/assets/avatars/labrador-retriever-rigged.glb',
    name: 'Labrador Retriever',
    role: 'Playful dog',
    about: 'a playful dog who loves guessing games',
    dialogue: {
      direction: 'offer a sound clue and invite a guess.',
      example: 'I hear a click and a hum. Can you find what’s making that sound?'
    },
    voice: { kokoro: 'am_fenrir', gender: 'male', accent: 'en-US' }
  },
  {
    id: 'alpaca',
    source: '/assets/avatars/alpaca-rigged.glb',
    name: 'Alpaca',
    role: 'Gentle trail guide',
    about: 'a gentle alpaca with an eye for patterns',
    dialogue: {
      direction: 'pause to let the visitor spot a detail.',
      example: 'See how the light falls in stripes? Let’s follow one.'
    },
    voice: { kokoro: 'af_heart', gender: 'female', accent: 'en-US' }
  }
]

export const ANIMAL_AVATAR_OPTIONS = Object.fromEntries(
  ANIMAL_CHARACTERS.map(({ name, source }) => [name, source])
)
const animalIds = new Map(ANIMAL_CHARACTERS.map(({ source, id }) => [source, id]))
export function animalId(source?: string | null): AnimalId | undefined {
  return source ? animalIds.get(source) : undefined
}
export const isAnimalAvatar = (source?: string | null): boolean => animalId(source) !== undefined
