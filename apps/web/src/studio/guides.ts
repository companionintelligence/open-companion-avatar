import { CANNOT_SAVE, dropsDownloads } from '../lib/saveFile'
import { filesHandler, saveToFiles } from './iosExport'
import {
  characterById,
  isLocalRig,
  savedAvatar,
  type Character,
  type Performance
} from '@ci-avatar/core/services/studio'
import { bodies, limit, parsePack, type Body, type Pack } from './format'

// The public pack parser must never accept private references. A browser
// library can link a guide to an editable design without duplicating its fit.
export type LocalGuide = Pack & { workshop?: string }
export function parseLocalGuide(value: unknown): LocalGuide {
  if (!value || typeof value !== 'object' || !Object.hasOwn(value, 'workshop')) return parsePack(value)
  const { workshop, ...pack } = value as LocalGuide
  if (typeof workshop !== 'string' || !/^studio:[a-f0-9]{24}:[1-9]\d*$/.test(workshop))
    throw Error('Invalid local design reference.')
  return { ...parsePack(pack), workshop }
}

export function selectionFor(source: string) {
  return source.startsWith('blob:') || source.startsWith('orb:local-') || isLocalRig(source)
    ? source
    : undefined
}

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
export function perform(p: LocalGuide): Performance {
  const b = base(p.body)
  return {
    light: p.light,
    manner: p.manner,
    voicePreset: p.voice,
    character: {
      id: 'studio-' + p.body,
      source: (p.workshop && savedAvatar(p.workshop)?.source) || b.outfits?.[p.outfit]?.source || b.source,
      name: p.name,
      role: p.role,
      about: p.role,
      dialogue: { direction: p.direction, example: p.example },
      voice: base(p.voice).voice
    }
  }
}
export function initial(source: string, active?: Performance): LocalGuide {
  const id =
    bodies.find((id) => base(id).source === source || base(id).outfits?.some((o) => o.source === source)) ??
    'june'
  const linked = savedAvatar(source)
  const seed = {
    ...start(id),
    ...(linked && { workshop: linked.source, name: linked.design.name, role: linked.design.role }),
    outfit: Math.max(0, base(id).outfits?.findIndex((o) => o.source === source) ?? 0)
  }
  if (!active || active.character.source !== source) return seed
  const { name, role, dialogue } = active.character
  return parseLocalGuide({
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
  const list: unknown = JSON.parse(data || '[]')
  if (!Array.isArray(list) || list.length > limit) throw Error('Invalid character collection.')
  return list.map(parseLocalGuide)
}
export function store(list: LocalGuide[], previous: LocalGuide[]) {
  // Avoid accidentally overwriting another open tab's newer edits.
  if (JSON.stringify(saved()) !== JSON.stringify(previous))
    throw Error('Another tab changed the library. Reopen Studio before saving.')
  if (list.length > limit)
    throw Error('The library is full. Export and remove a guide before saving another.')
  const safe = list.map(parseLocalGuide)
  localStorage.setItem(key, JSON.stringify(safe))
  return safe
}
/** Check before starting a large ZIP or GPU export. Local previews and on-device storage remain available. */
export function canExportStudioFile() {
  return !dropsDownloads() || !!filesHandler()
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
