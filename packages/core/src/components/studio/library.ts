import { createSimpleStore, type SimpleStore } from '@hexafield/simple-store'
import type { Character } from '../../services/characters/characters'
import { isDesign, roles, voices, type Design } from './design'

export const libraryKey = 'ci_avatar_studio_v1'
export const isStudio = (source: string) => source.startsWith('studio:')
interface Entry {
  source: string
  design: Design
  portrait?: string
}
export interface SavedAvatar extends Entry {
  character: Character
}

function entry({ source, design, portrait }: Entry): SavedAvatar {
  const { name, role, voice } = design
  return {
    source,
    design,
    portrait,
    character: { source, id: source, role, name, about: roles[role], voice: voices[voice] }
  }
}

function readLibrary(): SavedAvatar[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(libraryKey) ?? '[]')
    if (Array.isArray(data))
      return data
        .filter(
          (item) =>
            item &&
            typeof item.source === 'string' &&
            /^studio:[a-f0-9]{24}:\d+$/.test(item.source) &&
            isDesign(item.design) &&
            (item.portrait === undefined ||
              (typeof item.portrait === 'string' &&
                item.portrait.length < 50000 &&
                /^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(item.portrait)))
        )
        .map(entry)
  } catch {
    // Storage can be blocked in private browsing. The editor and file export still work.
  }
  return []
}

// The type is written out so that packages/harbour can emit its declarations.
export const library: SimpleStore<SavedAvatar[]> = createSimpleStore(readLibrary())
const idOf = (source: string) => source.split(':')[1]
export const savedAvatar = (source: string) =>
  isStudio(source) ? library.get().find((item) => idOf(item.source) === idOf(source)) : undefined

// A revision is part of the loader cache key. A selection saved before an edit follows the new revision.
export function latestModel(source: string, fallback: string) {
  return isStudio(source) ? (savedAvatar(source)?.source ?? fallback) : source
}

function commit(avatars: SavedAvatar[]) {
  try {
    localStorage.setItem(
      libraryKey,
      JSON.stringify(avatars.map(({ source, design, portrait }) => ({ source, design, portrait })))
    )
  } catch {
    throw new Error('Could not save on this device. Check browser storage or download the design instead.')
  }
  library.set(avatars)
}

export function saveAvatar(design: Design, portrait?: string, replace?: string) {
  if (!isDesign(design)) throw new Error('Check the name and design choices.')
  const id = replace
    ? idOf(replace)
    : Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, '0')).join('')
  const revision = replace ? Number(replace.split(':')[2]) + 1 : 1
  const source = `studio:${id}:${revision}`
  const previous = readLibrary()
  if (replace && !previous.some((item) => item.source === replace))
    throw new Error('This avatar changed in another tab. Save a copy to keep your changes.')
  commit([entry({ source, design, portrait }), ...previous.filter((item) => item.source !== replace)])
  return source
}

export function deleteAvatar(source: string) {
  commit(readLibrary().filter((item) => item.source !== source))
}
