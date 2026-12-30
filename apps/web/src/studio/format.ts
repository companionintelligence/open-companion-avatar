import { ANIMAL_CHARACTERS } from '../../../../packages/core/src/components/scene/avatar/animalCatalog.ts'
import { paths, fingerprints } from './fingerprints.ts'
/** Pure data contract shared by the app and the operator's offline catalog publisher. */
export const bodies = [
  'june',
  'neural-jane',
  'neural-john',
  'neural-sasha',
  'neural-jack',
  ...ANIMAL_CHARACTERS.map(({ id }) => id),
  'maya',
  'iris',
  'theo',
  'felix',
  'ruby',
  'harriet',
  'stella',
  'jasper',
  'oscar',
  'simon',
  'arthur'
] as const
export const looks = ['studio', 'warm_amber', 'cool_azure', 'clean_white'] as const
export const styles = ['friendly', 'calm', 'thoughtful', 'playful', 'professional', 'energetic'] as const
export const outfitCount: Record<string, number> = { maya: 2, harriet: 2, oscar: 2, arthur: 2 }
export type Body = (typeof bodies)[number]
export interface Pack {
  format: 'companion.guide'
  version: 1
  body: Body
  outfit: number
  name: string
  role: string
  direction: string
  example: string
  voice: Body
  manner: (typeof styles)[number]
  light: (typeof looks)[number]
}
const allowed = [
  'format',
  'version',
  'body',
  'outfit',
  'name',
  'role',
  'direction',
  'example',
  'voice',
  'manner',
  'light'
]
function clean(input: unknown, label: string, max: number) {
  if (
    typeof input !== 'string' ||
    !input.trim() ||
    input.length > max ||
    /[\p{Cc}\p{Cf}<>]|(?:https?|data|file|javascript):|\bBearer\s|\bsk-[\w-]{12}/iu.test(input)
  )
    throw Error(
      'Check ' + label + '. Use plain text up to ' + max + ' characters without links or credentials.'
    )
  return input.trim().normalize('NFC')
}
export function parsePack(raw: unknown): Pack {
  if (
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    Object.keys(raw).length !== allowed.length ||
    !allowed.every((key) => Object.hasOwn(raw, key))
  )
    throw Error('Choose a Studio character pack with only guide settings.')
  const p = raw as Pack
  if (p.format !== 'companion.guide' || p.version !== 1)
    throw Error('This version of the character pack is unsupported.')
  if (
    !bodies.includes(p.body) ||
    !bodies.includes(p.voice) ||
    !Number.isInteger(p.outfit) ||
    p.outfit < 0 ||
    p.outfit >= (outfitCount[p.body] ?? 1) ||
    !styles.includes(p.manner) ||
    !looks.includes(p.light)
  )
    throw Error('This pack refers to an unavailable body, voice, outfit or style.')
  const name = clean(p.name, 'the name', 36)
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .’'-]*$/u.test(name))
    throw Error('Use a name with letters, spaces, numbers or hyphens.')
  return {
    format: 'companion.guide',
    version: 1,
    name,
    role: clean(p.role, 'the role', 72),
    direction: clean(p.direction, 'the direction', 240),
    example: clean(p.example, 'the example', 240),
    body: p.body,
    outfit: p.outfit,
    voice: p.voice,
    manner: p.manner,
    light: p.light
  }
}
export const limit = 48
export function readShelf(data: unknown): Pack[] {
  if (!Array.isArray(data) || data.length > limit) throw Error('Invalid character collection.')
  return data.map(parsePack)
}
function assetRights(ref: string) {
  if (ref.startsWith('/assets/avatars/rocketbox/'))
    return 'Microsoft Rocketbox (MIT), ch-bas conversion, Companion rebuild'
  const animal = ANIMAL_CHARACTERS.find(({ source }) => source === ref)
  if (animal)
    return animal.name + ' by grab3d.com (CC0-1.0 per GLB metadata). This pack references the bundled model.'
  return 'Companion bundled portrait. Separate likeness permission required for reuse.'
}
export function portablePack(input: Pack) {
  const p = parsePack(input)
  return {
    ...p,
    assets: paths[p.body][p.outfit].map((ref) => ({
      ref,
      sha256: fingerprints[ref],
      rights: assetRights(ref)
    }))
  }
}
export function readPackFile(data: string) {
  if (data.length > 8192) throw Error('Pack too large. Choose a Studio JSON file up to 8 KB.')
  let p: unknown
  try {
    p = JSON.parse(data)
  } catch {
    throw Error('Choose a Studio character pack in JSON format.')
  }
  if (!p || typeof p !== 'object' || !('assets' in p)) return parsePack(p)
  const { assets, ...fields } = p
  const guide = parsePack(fields)
  const expected = portablePack(guide).assets
  if (
    !Array.isArray(assets) ||
    assets.length !== expected.length ||
    !expected.every((e, i) => {
      const a = assets[i]
      return (
        a &&
        typeof a === 'object' &&
        Object.keys(a).length === 3 &&
        a.ref === e.ref &&
        a.sha256 === e.sha256 &&
        a.rights === e.rights
      )
    })
  )
    throw Error('The bundled assets differ from this pack. Verify the app version and asset permissions.')
  return guide
}
