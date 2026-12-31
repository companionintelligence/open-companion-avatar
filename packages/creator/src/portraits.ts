import type { Recipe } from './types'
import { validBake, type PortraitBake } from './portraitBake'

// V2 stores relative changes separately from the editable controls. Removing
// a fit, re-fitting or sharing only the clothes must discard them as a unit.
export const proportions = [
  'eyeSize',
  'eyeTilt',
  'bridge',
  'noseSize',
  'mouth',
  'lipSize',
  'cheek',
  'jaw',
  'faceWidth',
] as const
export type Proportions = Record<(typeof proportions)[number], number>
export type PhotoIdentity = { offsets: number[]; skin: PortraitBake; views: number } & (
  | { version: 1 }
  | { version: 2; proportions: Proportions }
)
function validProportions(p: Proportions) {
  return (
    !!p &&
    Object.keys(p).length === proportions.length &&
    proportions.every((key) => Number.isInteger(p[key]) && Math.abs(p[key]) <= 100)
  )
}
function validIdentity(id: PhotoIdentity) {
  return (
    !!id &&
    ((id.version === 1 && Object.keys(id).length === 4) ||
      (id.version === 2 && Object.keys(id).length === 5 && validProportions(id.proportions))) &&
    Number.isInteger(id.views) &&
    id.views > 0 &&
    id.views <= 6 &&
    Array.isArray(id.offsets) &&
    id.offsets.length === 1404 &&
    id.offsets.every((n) => Number.isInteger(n) && Math.abs(n) <= 1260) &&
    validBake(id.skin)
  )
}

export const cuts = ['crop', 'sweep', 'coils', 'bob', 'waves', 'bun', 'none'] as const
export const brows = ['soft', 'arched', 'full', 'natural'] as const
export const ensembles = {
  denim: 'Denim',
  shirt: 'Pinstripe',
  winter: 'Quilted jacket',
  tailoring: 'Tailored suit',
  tee: 'Tee & jeans',
  skirt: 'Shirt & skirt',
} as const
export const complexionNames = ['umber', 'ochre', 'rose', 'chestnut', 'honey', 'sand'] as const
export const skinSources = [
  'african_female',
  'asian_female',
  'caucasian_female',
  'african_male',
  'asian_male',
  'caucasian_male',
] as const
export const sculpt = {
  frame: 'Frame',
  contour: 'Contour',
  structure: 'Structure',
  cheek: 'Cheekbones',
  bridge: 'Nose depth',
  mouth: 'Mouth width',
} as const
export type Portrait = Record<keyof typeof sculpt, number> & {
  cut: (typeof cuts)[number]
  brow: (typeof brows)[number]
  complexion: (typeof complexionNames)[number]
  look: keyof typeof ensembles
  identity?: PhotoIdentity
  footwear?: 'dress' | 'casual'
}
export function shoeStyle(p: Portrait) {
  return p.footwear ?? (['tailoring', 'skirt', 'shirt'].includes(p.look) ? 'dress' : 'casual')
}
export function validPortrait(r: Recipe) {
  const p = r.portrait
  if (p === undefined) return true
  return (
    !!p &&
    typeof p === 'object' &&
    Object.keys(p).length ===
      (Object.hasOwn(p, 'footwear') ? 11 : 10) + Number(Object.hasOwn(p, 'identity')) &&
    (!Object.hasOwn(p, 'identity') || validIdentity(p.identity!)) &&
    (!Object.hasOwn(p, 'footwear') || p.footwear === 'dress' || p.footwear === 'casual') &&
    r.family === 'person' &&
    !r.seated &&
    !r.pack &&
    !r.layers &&
    !r.clothMotion &&
    cuts.includes(p.cut) &&
    brows.includes(p.brow) &&
    complexionNames.includes(p.complexion) &&
    typeof p.look === 'string' &&
    Object.hasOwn(ensembles, p.look) &&
    (Object.keys(sculpt) as (keyof typeof sculpt)[]).every(
      (k) => Number.isInteger(p[k]) && Math.abs(p[k]) <= 100,
    )
  )
}

function portrait(
  name: string,
  complexion: Portrait['complexion'],
  cut: Portrait['cut'],
  brow: Portrait['brow'],
  look: Portrait['look'],
  [frame, contour, structure, cheek, bridge, mouth]: number[],
  edits: Partial<Omit<Recipe, 'portrait'>>,
) {
  const recipe: Recipe = {
    version: 1,
    family: 'person',
    outfit: 'jacket',
    hair: 'none',
    glasses: false,
    skin: '#ffffff',
    hairColor: '#281917',
    top: '#ffffff',
    bottom: '#ffffff',
    shoes: '#ffffff',
    iris: '#644133',
    accent: '#ffffff',
    height: 0,
    build: 0,
    headSize: 0,
    earSize: 0,
    eyeSize: 0,
    portrait: {
      frame,
      contour,
      structure,
      cheek,
      bridge,
      mouth,
      complexion,
      cut,
      brow,
      look,
    },
    ...edits,
  }
  return { name, recipe }
}
// Allow the standalone cloth runtime to import validation without the catalog.
export const people = /* @__PURE__ */ (() => [
  portrait('Leila', 'rose', 'waves', 'natural', 'denim', [-96, 66, -52, 8, -14, 17], {
    iris: '#517473',
    age: 12,
    hairColor: '#49261c',
    jaw: -26,
    lipSize: 9,
    eyeTilt: 18,
    noseSize: -32,
    earrings: 'hoops',
    lipstick: '#af4657',
    blush: '#da6569',
    eyeliner: true,
  }),
  portrait('Malik', 'chestnut', 'coils', 'full', 'tailoring', [96, -86, -66, 30, 18, 32], {
    jaw: 49,
    height: 20,
    build: 6,
    age: 21,
    hairColor: '#181313',
    iris: '#3e241a',
    facialHair: 'beard',
  }),
  portrait('Mei', 'ochre', 'bob', 'soft', 'skirt', [-94, 42, 85, 29, 25, -10], {
    jaw: -40,
    age: 5,
    iris: '#523529',
    hairColor: '#251c1e',
    eyeTilt: 39,
    lipSize: 28,
    lipstick: '#ae4046',
    earrings: 'drops',
  }),
  portrait('Elias', 'sand', 'sweep', 'natural', 'shirt', [93, 47, -80, -14, 41, 36], {
    jaw: 24,
    age: 49,
    hairColor: '#53392d',
    iris: '#4f747d',
    glasses: true,
    facialHair: 'beard',
    noseSize: 15,
  }),
  portrait('Nia', 'umber', 'coils', 'natural', 'tee', [-97, -85, -46, 39, 4, 15], {
    age: 12,
    hairColor: '#211719',
    iris: '#452717',
    faceWidth: -14,
    eyeSize: 28,
    lipSize: 28,
    earrings: 'hoops',
    lipstick: '#9f3648',
    shadow: '#a05b48',
  }),
  portrait('Jonah', 'honey', 'crop', 'full', 'winter', [89, 31, 72, -16, 24, -29], {
    age: 27,
    eyeTilt: 28,
    jaw: 37,
    build: -11,
    hairColor: '#211818',
    iris: '#483425',
    noseSize: 14,
  }),
  portrait('Mira', 'rose', 'bun', 'natural', 'skirt', [-82, 34, -85, 26, 18, 8], {
    age: 91,
    hairColor: '#bcb3a8',
    iris: '#807052',
    jaw: -24,
    earrings: 'drops',
    lipSize: 8,
    glasses: true,
  }),
  portrait('Amir', 'chestnut', 'none', 'soft', 'denim', [85, -54, -55, 20, 10, 32], {
    build: 22,
    age: 90,
    hairColor: '#8c8980',
    jaw: 51,
    facialHair: 'moustache',
    iris: '#553a21',
  }),
  portrait('June', 'rose', 'sweep', 'soft', 'winter', [-72, 24, 2, 45, -21, 2], {
    age: 0,
    hairColor: '#963f22',
    freckles: true,
    iris: '#577f67',
    eyeSize: 24,
    noseSize: -24,
    jaw: -21,
    earrings: 'stars',
  }),
])()
export const varyPortrait = (current: Recipe) => {
  const options = people.filter(
    (x) => x.recipe.portrait?.complexion !== current.portrait?.complexion,
  )
  const pick = <T>(values: readonly T[]) => values[Math.floor(Math.random() * values.length)]
  const r = pick(options).recipe
  return {
    ...r,
    jaw: Math.floor(Math.random() * 141) - 70,
    portrait: {
      ...r.portrait!,
      cut: pick(cuts),
      look: pick(Object.keys(ensembles) as Portrait['look'][]),
    },
  }
}
