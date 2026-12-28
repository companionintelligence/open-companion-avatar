import {
  varyPortrait,
  isCreature,
  isRecipe,
  randomRecipe,
  type Recipe,
} from '@ci-avatar/creator/recipes'
import type { CharacterVoice } from '../../services/characters/characters'

// Each row uses one bind pose, eye height and joint palette. Clothes travel with the skin they cover.
export const frames = [
  {
    faces: ['Cara', 'Brit', 'Ash', 'Courtney', 'Ashley', 'Tess'],
    cuts: {
      Cara: 'Bun',
      Courtney: 'Curls',
      Brit: 'Locs',
      Ash: 'Crop',
      Ashley: 'Side sweep',
      Tess: 'Pixie',
    },
    looks: { Ash: 'Hoodie', Brit: 'Varsity', Ashley: 'Jacket', Tess: 'Scarf' },
    glasses: 'Tess',
    eyes: 1.634,
  },
  {
    faces: ['Greg', 'Noor', 'Brad', 'Toby'],
    cuts: { Greg: 'Side part', Noor: 'Curls', Toby: 'Quiff' },
    looks: {
      Greg: 'Varsity',
      Noor: 'Hoodie',
      Brad: 'Tee',
      Toby: 'Shirt',
      Trevor: 'Puffer',
    },
    glasses: 'Greg',
    eyes: 1.726,
  },
] as const

export type Face = (typeof frames)[number]['faces'][number]
type Keys<T> = T extends unknown ? keyof T : never
export type Hair = Keys<(typeof frames)[number]['cuts']> | 'none' | 'photo'
export type Outfit = Keys<(typeof frames)[number]['looks']>
export const frameOf = (face: Face) =>
  frames.find((group) => (group.faces as readonly string[]).includes(face))!
export const voices = {
  Heart: { kokoro: 'af_heart', gender: 'female', accent: 'en-US' },
  George: { kokoro: 'bm_george', gender: 'male', accent: 'en-GB' },
  Emma: { kokoro: 'bf_emma', gender: 'female', accent: 'en-GB' },
  Michael: { kokoro: 'am_michael', gender: 'male', accent: 'en-US' },
} as const satisfies Record<string, CharacterVoice>

export const roles = {
  Companion: 'a friendly companion who listens and thinks things through with you',
  Guide: 'a curious guide who helps you explore your surroundings',
  Coach: 'an encouraging coach who breaks goals into small steps',
  Storyteller: 'a storyteller who draws on the details you share',
}

export const skinTones = [
  '#f5c6a5',
  '#e7a686',
  '#cb8867',
  '#ac6d4b',
  '#905846',
  '#794532',
  '#5c3428',
  '#41261f',
]
export function nearestTone(pixel: ArrayLike<number>) {
  const distances = skinTones.map((tone) =>
    [0, 1, 2].reduce(
      (d, i) => d + (pixel[i] - parseInt(tone.slice(1 + i * 2, 3 + i * 2), 16)) ** 2,
      0,
    ),
  )
  return distances.indexOf(Math.min(...distances))
}

export const dyes = {
  Snow: '#eae9e4',
  Sand: '#d5a563',
  Copper: '#ad5336',
  Coral: '#d85b55',
  Plum: '#975489',
  Iris: '#7662c7',
  Navy: '#344e86',
  Lake: '#348bb2',
  Teal: '#147a74',
  Moss: '#596c4a',
  Cocoa: '#58372d',
  Ink: '#242630',
}
export const scales = ['height', 'build', 'width', 'jaw', 'spacing', 'nose'] as const
export const pigments = ['hairColor', 'top', 'bottom', 'shoes'] as const
export const channelNames = {
  hairColor: 'Hair color',
  top: 'Top',
  bottom: 'Bottom',
  shoes: 'Shoes',
}
export const panels = ['Profile', 'Face', 'Hair', 'Outfit', 'Motion'] as const
export type Panel = (typeof panels)[number]
// A fixed size, masked RGB face map, with no file metadata, links or original photograph.
export const mapWidth = 120
export const mapHeight = 150
export const features = [
  'chin',
  'eyeSize',
  'noseWidth',
  'mouthWidth',
  'lipHeight',
  'mouthLevel',
  'browLevel',
] as const
export const detailWidth = 512
export const detailHeight = 640
export const crownWidth = 400
export const crownHeight = 300
const originalDesignBytes = 2 * 1024 * 1024
export const designBytes = 4 * 1024 * 1024
export const shirtWidth = 128,
  shirtHeight = 160
export const fabricWidth = 192,
  fabricHeight = 416
export const bodyViews = ['front', 'back', 'left', 'right'] as const
export type BodyView = (typeof bodyViews)[number]
export type HairView = Exclude<BodyView, 'front'>
export const hairViewWidth = 224,
  hairViewHeight = 216
// Section diameters in 1/10000 of the observed nose-to-ankle distance.
// Missing sections are zero. Shoulder to hip, then hip to ankle.
export const torsoSections = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1]
export const legSections = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]
export type Silhouette = { widths: number[]; depths: number[] }
export const measurements = ['shoulders', 'waist', 'hips', 'depth', 'arms', 'knee'] as const
export type BodyFit = Record<(typeof measurements)[number], number> & {
  fronts: number
  profiles: number
  backs?: number
  silhouette?: Silhouette
  fabricMaps?: Partial<Record<BodyView, string>>
  shirt?: string
}
function validSilhouette(s: Silhouette) {
  const sections = (rows: number[]) =>
    Array.isArray(rows) &&
    rows.length === torsoSections.length + legSections.length &&
    rows.every((v) => Number.isInteger(v) && v >= 0 && v <= 4000)
  return (
    !!s &&
    typeof s === 'object' &&
    Object.keys(s).length === 2 &&
    sections(s.widths) &&
    sections(s.depths)
  )
}
function validMaps(maps: Partial<Record<BodyView, string>>, length: number, front: boolean) {
  if (!maps || typeof maps !== 'object' || Array.isArray(maps)) return false
  const views = Object.keys(maps) as BodyView[]
  return (
    views.length > 0 &&
    views.every((view) => {
      const map = maps[view]
      return (
        bodyViews.includes(view) &&
        (front || view !== 'front') &&
        typeof map === 'string' &&
        map.length === length &&
        /^[a-zA-Z0-9+/]+$/.test(map)
      )
    })
  )
}
function validBody(b: BodyFit) {
  const count = (n: number) => Number.isInteger(n) && n >= 0 && n <= 24
  return (
    !!b &&
    typeof b === 'object' &&
    Object.keys(b).length ===
      measurements.length +
        2 +
        Number(b.shirt !== undefined) +
        Number(b.backs !== undefined) +
        Number(b.silhouette !== undefined) +
        Number(b.fabricMaps !== undefined) &&
    measurements.every((key) => Number.isInteger(b[key]) && Math.abs(b[key]) <= 100) &&
    count(b.fronts) &&
    count(b.profiles) &&
    (b.backs === undefined || count(b.backs)) &&
    b.fronts > 0 &&
    b.fronts + b.profiles + (b.backs ?? 0) <= 24 &&
    (b.silhouette === undefined || validSilhouette(b.silhouette)) &&
    (b.fabricMaps === undefined || validMaps(b.fabricMaps, fabricWidth * fabricHeight * 4, true)) &&
    (b.shirt === undefined ||
      (typeof b.shirt === 'string' &&
        b.shirt.length === shirtWidth * shirtHeight * 4 &&
        /^[a-zA-Z0-9+/]+$/.test(b.shirt)))
  )
}
// New detailed portraits store compressed, masked RGBA and 468 displacements in tenths of a mm.
// Keep the old RGB design format readable on the same devices.
export type Likeness = Record<(typeof features)[number], number> & {
  pixels: string
  offsets?: number[]
  hairMap?: string
  hairViews?: Partial<Record<HairView, string>>
  views?: number
  body?: BodyFit
}
function validFit(fit: Likeness) {
  return (
    !!fit &&
    typeof fit === 'object' &&
    Object.keys(fit).length ===
      features.length +
        (fit.offsets ? 2 : 1) +
        (fit.hairMap !== undefined ? 1 : 0) +
        (fit.hairViews !== undefined ? 1 : 0) +
        (fit.body !== undefined ? 1 : 0) +
        (fit.views !== undefined ? 1 : 0) &&
    (fit.views === undefined ||
      (Number.isInteger(fit.views) && fit.views >= 1 && fit.views <= 24)) &&
    (fit.body === undefined || validBody(fit.body)) &&
    (fit.hairViews === undefined ||
      (!!fit.hairMap &&
        validMaps(fit.hairViews, (hairViewWidth * hairViewHeight * 2 * 4) / 3, false))) &&
    (fit.hairMap === undefined ||
      (!!fit.offsets &&
        typeof fit.hairMap === 'string' &&
        fit.hairMap.length === (crownWidth * crownHeight * 2 * 4) / 3 &&
        /^[A-Za-z0-9+/]+$/.test(fit.hairMap))) &&
    features.every((k) => Number.isInteger(fit[k]) && Math.abs(fit[k]) <= 100) &&
    typeof fit.pixels === 'string' &&
    (fit.offsets !== undefined
      ? Array.isArray(fit.offsets) &&
        fit.offsets.length === 468 * 3 &&
        fit.offsets.every((offset) => Number.isInteger(offset) && Math.abs(offset) <= 160) &&
        fit.pixels.length > 0 &&
        fit.pixels.length <= 1800000 &&
        fit.pixels.length % 4 === 0 &&
        /^[A-Za-z0-9+/]+={0,2}$/.test(fit.pixels)
      : fit.pixels.length === mapWidth * mapHeight * 4 && /^[A-Za-z0-9+/]+$/.test(fit.pixels))
  )
}
export const fabrics = ['Cotton', 'Silk', 'Denim', 'Off'] as const
export type Design = {
  workshop?: Recipe
  fabric?: (typeof fabrics)[number]
  breeze?: number
  cape?: boolean
  tone?: string
  iris?: string
  fit?: Likeness
  version: 1
  name: string
  role: keyof typeof roles
  voice: keyof typeof voices
  face: Face
  hair: Hair
  outfit: Outfit
  glasses: boolean
  skin: number
} & Record<(typeof scales)[number], number> &
  Record<(typeof pigments)[number], string>

export const start: Design = {
  workshop: undefined,
  version: 1,
  tone: undefined,
  iris: undefined,
  fit: undefined,
  fabric: 'Cotton',
  breeze: 0,
  cape: false,
  name: 'Alex',
  role: 'Companion',
  voice: 'Heart',
  face: 'Cara',
  hair: 'Courtney',
  outfit: 'Ash',
  glasses: false,
  skin: 2,
  hairColor: dyes.Cocoa,
  top: dyes.Teal,
  bottom: dyes.Ink,
  shoes: dyes.Snow,
  height: 0,
  build: 0,
  width: 0,
  jaw: 0,
  spacing: 0,
  nose: 0,
}

// A recipe has one physical frame regardless of which library character
// was open before. Carry only the persona and the cloth preferences.
export function fromRecipe(workshop: Recipe, base: Design = start): Design {
  const { name, role, voice, fabric, breeze } = base
  return {
    ...start,
    workshop,
    name,
    role,
    voice,
    fabric:
      isCreature(workshop.family)
        ? 'Off'
        : (workshop.portrait && !base.workshop?.portrait && fabric === 'Off') || (base.workshop && isCreature(base.workshop.family))
          ? 'Cotton'
          : fabric,
    breeze,
  }
}

export function changeFace(design: Design, face: Face): Design {
  if (design.workshop) design = { ...design, workshop: undefined }
  if (design.face !== face)
    design = {
      ...design,
      fit: undefined,
      hair: design.hair === 'photo' ? 'none' : design.hair,
    }
  if (frameOf(face) === frameOf(design.face)) return { ...design, face }
  return frameOf(face) === frames[0]
    ? { ...design, face, hair: 'Cara', outfit: 'Ash' }
    : { ...design, face, hair: 'Greg', outfit: 'Toby' }
}

export function shuffle(design: Design): Design {
  if (design.workshop?.portrait) return fromRecipe(varyPortrait(design.workshop), design)
  if (design.workshop) return fromRecipe(randomRecipe(design.workshop.family), design)
  const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)]
  const group = pick(frames)
  const dye = () => pick(Object.values(dyes))
  return {
    ...design,
    fit: undefined,
    tone: undefined,
    iris: undefined,
    face: pick<Face>(group.faces),
    hair: pick(Object.keys(group.cuts) as Hair[]),
    outfit: pick(Object.keys(group.looks) as Outfit[]),
    glasses: Math.random() < 0.35,
    skin: Math.floor(Math.random() * skinTones.length),
    top: dye(),
    bottom: dye(),
    shoes: dye(),
    hairColor: pick([dyes.Ink, dyes.Copper, dyes.Cocoa, dyes.Sand, dyes.Snow]),
    ...Object.fromEntries(scales.map((key) => [key, Math.floor(Math.random() * 161) - 80])),
  }
}

// Only these bounded choices can reach a loader. A design cannot point at a file or a remote service.
export const validName = (name: string) =>
  /^[\p{L}\p{M}\p{N} .’'-]{1,32}$/u.test(name.trim()) && /[\p{L}\p{N}]/u.test(name)
export function isDesign(input: unknown): input is Design {
  if (!input || typeof input !== 'object') return false
  const d = input as Design
  const group = frameOf(d.face)
  const choice = (options: object, id: string) =>
    typeof id === 'string' && Object.hasOwn(options, id)
  return (
    Object.keys(d).every((key) => Object.hasOwn(start, key)) &&
    d.version === 1 &&
    (d.workshop === undefined ||
      (isRecipe(d.workshop) && d.face === start.face && d.fit === undefined && !d.cape)) &&
    (d.fabric === undefined || fabrics.includes(d.fabric)) &&
    (d.breeze === undefined || (Number.isInteger(d.breeze) && d.breeze >= 0 && d.breeze <= 100)) &&
    (d.cape === undefined || typeof d.cape === 'boolean') &&
    (d.fit === undefined || validFit(d.fit)) &&
    [d.iris, d.tone].every(
      (color) => color === undefined || (typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)),
    ) &&
    typeof d.name === 'string' &&
    d.name === d.name.trim() &&
    validName(d.name) &&
    choice(roles, d.role) &&
    choice(voices, d.voice) &&
    !!group &&
    (d.hair === 'none' || (d.hair === 'photo' && !!d.fit?.hairMap) || choice(group.cuts, d.hair)) &&
    choice(group.looks, d.outfit) &&
    typeof d.glasses === 'boolean' &&
    Number.isInteger(d.skin) &&
    d.skin >= 0 &&
    d.skin < skinTones.length &&
    pigments.every((key) => typeof d[key] === 'string' && /^#[\da-f]{6}$/i.test(d[key])) &&
    scales.every((key) => Number.isInteger(d[key]) && Math.abs(d[key]) <= 100)
  )
}

export async function importDesign(file: File): Promise<Design> {
  if (file.size <= designBytes) {
    const data: unknown = await file
      .text()
      .then((text) => JSON.parse(text))
      .catch(() => null)
    if (isRecipe(data)) return fromRecipe(data)
    if (
      isDesign(data) &&
      (file.size <= originalDesignBytes || data.fit?.body?.fabricMaps || data.fit?.hairViews)
    ) {
      if (data.fit?.offsets) {
        const { expandPortrait } = await import('./photograph')
        await expandPortrait(data.fit.pixels).catch(() => {
          throw new Error('This portrait is incomplete or damaged.')
        })
      }
      return { ...start, ...data }
    }
  }
  throw new Error('Choose a valid Avatar studio design (.json).')
}
