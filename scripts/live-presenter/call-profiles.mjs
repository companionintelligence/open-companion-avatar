import { existsSync } from 'node:fs'
import { join } from 'node:path'

const voices = new Set(['jane', 'jack', 'john', 'sasha', 'mara'])
const styles = new Map([
  ['bright', 'Sound upbeat and curious.'],
  ['warm', 'Be warm and encouraging.'],
  ['calm', 'Speak gently and give the caller space.'],
  ['direct', 'Be clear, succinct and practical.'],
])

function invalid() {
  throw Error('Invalid private character')
}

// The phone re-encodes a small square JPEG without EXIF. Check dimensions
// before sending it to an isolated renderer. Only accept one baseline image.
function portrait(value) {
  if (typeof value !== 'string' || value.length > 333332) invalid()
  const data = Buffer.from(value, 'base64')
  if (
    data.toString('base64') !== value ||
    data.readUInt16BE(0) !== 0xffd8 ||
    data.readUInt16BE(data.length - 2) !== 0xffd9
  )
    invalid()
  let size
  for (let i = 2; i + 4 < data.length; ) {
    if (data[i] !== 255) invalid()
    const tag = data[i + 1]
    const length = data.readUInt16BE(i + 2)
    if (length < 2 || i + 2 + length > data.length) invalid()
    if (tag === 0xda && size) return value
    if (tag === 0xc0 && !size) {
      size = data.readUInt16BE(i + 5)
      if (length < 11 || size < 160 || size > 512 || data.readUInt16BE(i + 7) !== size) invalid()
    } else if (![0xe0, 0xe1, 0xe2, 0xee, 0xdb, 0xc4, 0xdd].includes(tag)) invalid()
    i += 2 + length
  }
  invalid()
}

export function callProfile(actor, value = {}, capabilities = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  const { displayName, memory, voice, style, flash, body, clone, photo } = value
  if (
    displayName !== undefined &&
    (typeof displayName !== 'string' ||
      displayName.length > 32 ||
      !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .’'-]*$/u.test(displayName))
  )
    invalid()
  if (memory !== undefined && (typeof memory !== 'string' || memory.length > 480)) invalid()
  if (voice !== undefined && !voices.has(voice)) invalid()
  if (style !== undefined && !styles.has(style)) invalid()
  if (clone !== undefined && (!capabilities.clones?.includes(clone) || voice !== undefined)) invalid()
  if (flash !== undefined && typeof flash !== 'boolean') invalid()
  if (body !== undefined && typeof body !== 'boolean') invalid()
  if (flash && (body || photo || !capabilities.flash?.includes(actor))) invalid()
  if (body && (actor === 'mara' || !capabilities.body)) invalid()
  if (photo !== undefined && (actor !== 'mara' || !capabilities.photos)) invalid()
  return {
    displayName,
    memory,
    voice,
    style,
    flash,
    body,
    clone,
    photo: photo === undefined ? undefined : portrait(photo),
  }
}

export function character(name, profile) {
  const label = profile.displayName || name[0].toUpperCase() + name.slice(1)
  return (
    ' Mention your name only if asked. Your name is ' +
    label +
    '.' +
    (profile.style ? ' ' + styles.get(profile.style) : '')
  )
}

// All these are fictional, locally generated adult portraits. Only advertise
// pictures actually included in the installed presenter build.
export function guestCast(root) {
  const names = [
    'Ari',
    'Nia',
    'Mateo',
    'Elena',
    'Samir',
    'Amara',
    'Ezra',
    'Fern',
    'Owen',
    'Linh',
    'Zain',
    'Leila',
    'Noa',
    'Dara',
    'Reva',
    'Alice',
    'Victor',
    'Jules',
  ]
  const actors = [
    'jack',
    'sasha',
    'john',
    'jane',
    'jack',
    'mara',
    'john',
    'sasha',
    'jack',
    'jane',
    'john',
    'mara',
    'jane',
    'jack',
    'sasha',
    'jane',
    'john',
    'mara',
  ]
  return names
    .map((name, i) => ({
      name,
      voice: actors[i],
      style: [...styles.keys()][i % styles.size],
      photo: '/assets/presenter/cast/' + name.toLowerCase() + '.jpg',
    }))
    .filter((entry) => existsSync(join(root, entry.photo)))
}
