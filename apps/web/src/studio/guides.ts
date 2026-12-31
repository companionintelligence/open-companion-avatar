import { CANNOT_SAVE, dropsDownloads } from '../lib/saveFile'
import { filesHandler, saveToFiles } from './iosExport'
import { characterById, type Character, type Performance } from '@ci-avatar/core/services/studio'
import { bodies, limit, parsePack, readShelf, type Body, type Pack } from './format'

export function base(id: Body): Character {
  const actor = characterById(id)
  if (!actor) throw Error('Unknown Studio character.')
  return actor
}
export function start(id: Body): Pack {
  const c = base(id)
  return {
    format: 'companion.guide',
    version: 1,
    body: id,
    outfit: 0,
    name: c.name,
    role: c.role,
    direction: c.dialogue?.direction ?? 'Ask one question at a time.',
    example: c.dialogue?.example ?? 'What would you like to try?',
    voice: id,
    manner: 'friendly',
    light: 'studio'
  }
}
export function perform(p: Pack): Performance {
  const b = base(p.body)
  return {
    light: p.light,
    manner: p.manner,
    voicePreset: p.voice,
    character: {
      id: 'studio-' + p.body,
      source: b.outfits?.[p.outfit]?.source ?? b.source,
      name: p.name,
      role: p.role,
      about: p.role,
      dialogue: { direction: p.direction, example: p.example },
      voice: base(p.voice).voice
    }
  }
}
export function initial(source: string, active?: Performance): Pack {
  const id =
    bodies.find((id) => base(id).source === source || base(id).outfits?.some((o) => o.source === source)) ??
    'june'
  const seed = {
    ...start(id),
    outfit: Math.max(0, base(id).outfits?.findIndex((o) => o.source === source) ?? 0)
  }
  if (!active || active.character.source !== source) return seed
  const { name, role, dialogue } = active.character
  return parsePack({
    ...seed,
    name,
    role,
    ...dialogue,
    voice: active.voicePreset,
    manner: active.manner,
    light: active.light
  })
}

const key = 'ci.studio.guides.v1'
export function saved() {
  const data = localStorage.getItem(key)
  if (data && data.length > limit * 8192) throw Error('The local library is too large.')
  return readShelf(JSON.parse(data || '[]'))
}
export function store(list: Pack[], previous: Pack[]) {
  // Avoid accidentally overwriting another open tab's newer edits.
  if (JSON.stringify(saved()) !== JSON.stringify(previous))
    throw Error('Another tab changed the library. Reopen Studio before saving.')
  if (list.length > limit) throw Error('The library is full. Export and remove a guide before saving another.')
  const safe = list.map(parsePack)
  localStorage.setItem(key, JSON.stringify(safe))
  return safe
}
export function download(name: string, value: unknown) {
  return downloadFile(name, new Blob([JSON.stringify(value, null, 2) + '\n'], { type: 'application/json' }))
}
export async function downloadFile(name: string, blob: Blob) {
  const handler = filesHandler()
  if (handler) return saveToFiles(handler, name, blob)
  if (dropsDownloads()) throw Error(CANNOT_SAVE)
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
  return true
}
