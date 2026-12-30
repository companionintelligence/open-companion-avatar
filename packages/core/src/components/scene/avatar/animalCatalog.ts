import type { Character } from '../../../services/characters/characters'

/**
 * Animal guides have their own skeletons and authored clips. Keep them out of the
 * humanoid retargeting list and match only reviewed local assets, never a URL suffix.
 * The Studio asset index also reads these records without loading a renderer.
 */
export const ANIMAL_CHARACTERS: readonly Character[] = [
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
  }
]

export const ANIMAL_AVATAR_OPTIONS = Object.fromEntries(
  ANIMAL_CHARACTERS.map(({ name, source }) => [name, source])
)
const animals = new Set(ANIMAL_CHARACTERS.map(({ source }) => source))
export const isAnimalAvatar = (source?: string | null): boolean => !!source && animals.has(source)
