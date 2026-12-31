import type { WorkshopPack } from './packs'
export const bipeds = ['person', 'elf', 'fox', 'rabbit', 'bear', 'robot'] as const
export const creatures = ['wolf', 'griffin', 'dragon', 'stag', 'cat'] as const
export const families = [...bipeds, ...creatures] as const
export const hasWings = (family?: Family) => family === 'griffin' || family === 'dragon'
export const isCreature = (family?: Family) =>
  !!family && (creatures as readonly Family[]).includes(family)
export const usesOwnMotion = (r?: Recipe) => isCreature(r?.family) || r?.seated === true
export const materials = ['matte', 'woven', 'satin', 'metal'] as const
export const facialHairStyles = ['none', 'moustache', 'beard'] as const
export const hairstyles = [
  'short',
  'curls',
  'bob',
  'crest',
  'wrap',
  'braids',
  'puffs',
  'locs',
  'waves',
  'quiff',
  'none',
] as const
export const earrings = ['none', 'hoops', 'drops', 'stars'] as const
export const clips = ['none', 'daisy', 'barrettes', 'bow'] as const
export const outfits = ['hoodie', 'flight', 'tunic', 'jacket'] as const
// Permissions belong to a single file, never a shared design or a loaded recipe.
export const permissions = {
  personal: 'Only me · Noncommercial',
  community: 'Everyone · Noncommercial',
  commercial: 'Everyone · Commercial use allowed',
} as const
export type VrmAccess = keyof typeof permissions

export type Family = (typeof families)[number]
export type Recipe = {
  version: 1
  portrait?: import('./portraits').Portrait
  family: Family
  outfit: (typeof outfits)[number]
  hair: (typeof hairstyles)[number]
  glasses: boolean
  skin: string
  hairColor: string
  top: string
  bottom: string
  shoes: string
  iris: string
  accent: string
  height: number
  build: number
  headSize: number
  earSize: number
  eyeSize: number
  seated?: boolean
  shoulders?: number
  hips?: number
  faceWidth?: number
  jaw?: number
  eyeTilt?: number
  browArch?: number
  noseSize?: number
  lipSize?: number
  lipstick?: string
  shadow?: string
  blush?: string
  eyeliner?: boolean
  earrings?: (typeof earrings)[number]
  clip?: (typeof clips)[number]
  jewelry?: string
  noseRing?: boolean
  age?: number
  freckles?: boolean
  facialHair?: (typeof facialHairStyles)[number]
  hairMotion?: number
  clothMotion?: number
  material?: (typeof materials)[number]
  pack?: WorkshopPack
  layers?: WorkshopPack[]
  disabledPacks?: number[]
  packBase?: WorkshopPack['wardrobe']
}
