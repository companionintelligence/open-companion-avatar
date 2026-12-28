import { validPortrait } from './portraits'
export * from './portraits'
import { validRecipePacks } from './packs'
export * from './packs'
import {
  families,
  earrings,
  clips,
  hairstyles,
  outfits,
  materials,
  facialHairStyles,
  isCreature,
  type Family,
  type Recipe,
} from './types'
export * from './types'

export const collarNames = {
  hoodie: 'Hooded scarf',
  flight: 'Flight harness',
  tunic: 'Trimmed bandana',
  jacket: 'Medallion collar',
}

// Seven swatches per palette, in the same order as the editor's colour fields.
const palette = {
  person: ['#91533b', '#301e29', '#176d76', '#333044', '#fff1d5', '#482837', '#ffc354'],
  elf: ['#a4cfb2', '#352c59', '#1d6156', '#272941', '#603845', '#6f367c', '#ffcf6d'],
  fox: ['#df6d37', '#571f29', '#236479', '#25374b', '#66434b', '#144749', '#ffbf48'],
  rabbit: ['#f3d5ca', '#904e74', '#925699', '#483452', '#fff6ed', '#754252', '#ffbc66'],
  bear: ['#925637', '#58322e', '#ed9e46', '#35486b', '#46333a', '#382533', '#fef2d9'],
  dragon: ['#318b81', '#174552', '#28636f', '#ee8463', '#ffd898', '#ffb13a', '#ffc75b'],
  stag: ['#af6040', '#613c2b', '#326649', '#554531', '#352f31', '#4c3025', '#e3af57'],
  cat: ['#e89046', '#97412b', '#5b3d80', '#393960', '#fff9ea', '#2b9f85', '#ffd672'],
  wolf: ['#879baa', '#40465c', '#295363', '#c4d4dc', '#e9eff4', '#fcab45', '#e95035'],
  griffin: ['#f9eee3', '#d9a453', '#146d7c', '#234064', '#edab43', '#248b8a', '#f9c155'],
  robot: ['#e8eceb', '#194860', '#297c82', '#273b50', '#385165', '#4af4d8', '#ffa543'],
} as const
const styles: Record<Family, [Recipe['hair'], Recipe['outfit'], number, number]> = {
  person: ['curls', 'jacket', 0, 0],
  elf: ['bob', 'tunic', 25, -42],
  fox: ['none', 'flight', -25, 0],
  rabbit: ['none', 'hoodie', -62, -25],
  bear: ['none', 'jacket', -28, 85],
  robot: ['none', 'flight', 0, 35],
  dragon: ['none', 'flight', 0, 0],
  stag: ['none', 'tunic', 18, -8],
  cat: ['none', 'hoodie', -45, 0],
  wolf: ['none', 'jacket', 0, 0],
  griffin: ['none', 'tunic', 0, 0],
}
export function starter(family: Family): Recipe {
  const [skin, hairColor, top, bottom, shoes, iris, accent] = palette[family]
  const [hair, outfit, height, build] = styles[family]
  return {
    version: 1,
    family,
    hair,
    outfit,
    glasses: family === 'bear',
    skin,
    hairColor,
    top,
    bottom,
    shoes,
    iris,
    accent,
    height,
    build,
    headSize: 0,
    eyeSize: 0,
    earSize: 0,
  }
}
// A fresh editor session enables garment motion. Existing v1 files without the field stay rigid.
export function newCharacter(family: Family): Recipe {
  return isCreature(family) ? starter(family) : { ...starter(family), clothMotion: 65 }
}

const fields = Object.keys(starter('person'))
const optional = [
  'portrait',
  'jaw',
  'eyeTilt',
  'browArch',
  'noseSize',
  'lipSize',
  'lipstick',
  'shadow',
  'blush',
  'eyeliner',
  'earrings',
  'clip',
  'jewelry',
  'noseRing',
  'seated',
  'age',
  'faceWidth',
  'shoulders',
  'hips',
  'freckles',
  'facialHair',
  'material',
  'hairMotion',
  'clothMotion',
  'pack',
  'layers',
  'disabledPacks',
  'packBase',
]
export function isRecipe(v: unknown): v is Recipe {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const r = v as Recipe
  return (
    Object.keys(v).every((k) => fields.includes(k) || optional.includes(k)) &&
    (r.earrings === undefined || earrings.includes(r.earrings)) &&
    (r.clip === undefined || clips.includes(r.clip)) &&
    [r.eyeliner, r.noseRing].every((x) => x === undefined || typeof x === 'boolean') &&
    [r.lipstick, r.shadow, r.blush, r.jewelry].every(
      (c) => c === undefined || (typeof c === 'string' && /^#[\da-f]{6}$/i.test(c)),
    ) &&
    [
      r.jaw,
      r.eyeTilt,
      r.browArch,
      r.noseSize,
      r.lipSize,
      r.age,
      r.faceWidth,
      r.shoulders,
      r.hips,
      r.hairMotion,
      r.clothMotion,
    ].every((x) => x === undefined || (Number.isInteger(x) && Math.abs(x) <= 100)) &&
    (r.clothMotion === undefined || (!isCreature(r.family) && r.clothMotion >= 0)) &&
    (r.hairMotion === undefined || r.hairMotion >= 0) &&
    (r.seated === undefined || (!isCreature(r.family) && typeof r.seated === 'boolean')) &&
    (r.freckles === undefined || typeof r.freckles === 'boolean') &&
    (r.facialHair === undefined || facialHairStyles.includes(r.facialHair)) &&
    (r.material === undefined || materials.includes(r.material)) &&
    validRecipePacks(r) &&
    validPortrait(r) &&
    fields.every((k) => Object.hasOwn(v, k)) &&
    r.version === 1 &&
    families.includes(r.family) &&
    hairstyles.includes(r.hair) &&
    outfits.includes(r.outfit) &&
    typeof r.glasses === 'boolean' &&
    [r.skin, r.hairColor, r.top, r.bottom, r.shoes, r.iris, r.accent].every(
      (c) => typeof c === 'string' && /^#[\da-f]{6}$/i.test(c),
    ) &&
    [r.height, r.build, r.headSize, r.eyeSize, r.earSize].every(
      (x) => Number.isInteger(x) && Math.abs(x) <= 100,
    )
  )
}

export const makeupLooks = [
  { name: 'Bare', settings: {} },
  {
    name: 'Rose',
    settings: { lipstick: '#bc445e', shadow: '#ad666c', blush: '#f56172' },
  },
  {
    name: 'Plum',
    settings: {
      lipstick: '#681e52',
      shadow: '#a968cc',
      blush: '#db477e',
      eyeliner: true,
    },
  },
  {
    name: 'Coral',
    settings: {
      lipstick: '#f65b3f',
      shadow: '#f8b566',
      blush: '#fa6938',
      eyeliner: true,
    },
  },
  {
    name: 'Marine',
    settings: {
      lipstick: '#96494c',
      shadow: '#17d8d2',
      blush: '#f4887e',
      eyeliner: true,
    },
  },
  {
    name: 'Noir',
    settings: {
      lipstick: '#32162c',
      shadow: '#3d355b',
      blush: '#91344d',
      eyeliner: true,
    },
  },
] as const

export function applyMakeup(recipe: Recipe, index: number): Recipe {
  const next = { ...recipe }
  for (const key of ['lipstick', 'shadow', 'blush', 'eyeliner'] as const) delete next[key]
  return { ...next, ...makeupLooks[index].settings }
}
export const pigments = {
  lipstick: '#b3234f',
  shadow: '#704fba',
  blush: '#f67175',
  jewelry: '#ffd077',
}
export const faceDials = {
  jaw: 'Jaw shape',
  eyeTilt: 'Eye tilt',
  browArch: 'Brow arch',
  noseSize: 'Nose size',
  lipSize: 'Lip fullness',
} as const

// Named designs are complete starting recipes. Nothing in the editor needs
// the preset id or the catalog after a design has been saved.
function design(name: string, family: Family, settings: Partial<Recipe>, makeup = 0) {
  return {
    name,
    recipe: { ...applyMakeup(newCharacter(family), makeup), ...settings },
  }
}
// Allow the standalone cloth runtime to import validation without the catalog.
export const originals = /* @__PURE__ */ (() => [
  design(
    'Zuri',
    'person',
    {
      skin: '#5a301f',
      hair: 'puffs',
      hairColor: '#271922',
      noseSize: 72,
      lipSize: 78,
      eyeTilt: 28,
      browArch: 46,
      earrings: 'hoops',
      top: '#ce4c32',
      accent: '#ffcc59',
      outfit: 'hoodie',
      freckles: false,
      clip: 'daisy',
    },
    3,
  ),
  design('Soren', 'person', {
    skin: '#d4a37d',
    hair: 'quiff',
    hairColor: '#483240',
    faceWidth: 42,
    jaw: 92,
    eyeSize: -25,
    age: 44,
    facialHair: 'beard',
    noseSize: 43,
    iris: '#405378',
    top: '#225073',
    outfit: 'flight',
    shoulders: 68,
    glasses: true,
  }),
  design(
    'Lumi',
    'elf',
    {
      skin: '#c2adf9',
      iris: '#359bca',
      hair: 'waves',
      hairColor: '#39316a',
      faceWidth: -44,
      jaw: -46,
      eyeTilt: 84,
      browArch: 60,
      earrings: 'stars',
      clip: 'barrettes',
      top: '#49376a',
      accent: '#ffcc48',
      lipSize: 60,
    },
    4,
  ),
  design(
    'Kit',
    'person',
    {
      skin: '#f3b591',
      hair: 'bob',
      hairColor: '#bc4127',
      eyeSize: 20,
      eyeTilt: -41,
      age: -36,
      freckles: true,
      clip: 'bow',
      earrings: 'drops',
      headSize: 16,
      top: '#168370',
      accent: '#ffd38b',
      outfit: 'tunic',
      build: 50,
    },
    1,
  ),
  design('Idris', 'person', {
    skin: '#713f2b',
    hair: 'locs',
    hairColor: '#241d1f',
    faceWidth: 45,
    lipSize: 86,
    eyeliner: true,
    facialHair: 'moustache',
    noseSize: 78,
    jaw: 81,
    earrings: 'hoops',
    noseRing: true,
    build: 65,
    top: '#cc7a2a',
    accent: '#2c2026',
    outfit: 'jacket',
  }),
  design(
    'Aya',
    'person',
    {
      skin: '#b97049',
      hair: 'wrap',
      hairColor: '#775392',
      eyeTilt: 82,
      lipSize: 96,
      browArch: 78,
      earrings: 'drops',
      iris: '#483349',
      noseRing: true,
      top: '#743846',
      accent: '#ffc759',
      outfit: 'tunic',
      seated: true,
    },
    2,
  ),
  design(
    'River',
    'person',
    {
      skin: '#dba579',
      hair: 'crest',
      hairColor: '#03696d',
      eyeTilt: 65,
      faceWidth: -22,
      earrings: 'stars',
      noseRing: true,
      jewelry: '#a3eff7',
      jaw: -60,
      lipSize: 88,
      top: '#30364e',
      accent: '#24eedb',
      outfit: 'flight',
    },
    5,
  ),
  design('Elio', 'person', {
    skin: '#865039',
    hair: 'short',
    hairColor: '#beb0a3',
    age: 98,
    facialHair: 'moustache',
    eyeSize: -32,
    eyeTilt: -60,
    noseSize: 61,
    glasses: true,
    build: 74,
    top: '#456d51',
    accent: '#ffe4a5',
  }),
  design(
    'Mika',
    'person',
    {
      skin: '#edbc98',
      hair: 'braids',
      hairColor: '#252234',
      faceWidth: 54,
      eyeTilt: 76,
      browArch: -55,
      eyeSize: -6,
      clip: 'daisy',
      earrings: 'stars',
      top: '#962047',
      accent: '#fda385',
      outfit: 'hoodie',
    },
    1,
  ),
  design('Rune', 'elf', {
    skin: '#7dbfae',
    hair: 'waves',
    hairColor: '#e2e2c3',
    facialHair: 'beard',
    eyeTilt: 43,
    age: 62,
    jaw: 95,
    top: '#215554',
    accent: '#e6924d',
    eyeliner: true,
  }),
  design('Pip', 'rabbit', {
    hair: 'quiff',
    hairColor: '#e9b261',
    skin: '#f8dac0',
    clip: 'bow',
    glasses: true,
    top: '#6578a6',
    accent: '#ff9371',
  }),
  design('Nova', 'robot', {
    hair: 'crest',
    hairColor: '#f4b233',
    iris: '#41fff1',
    skin: '#87bccd',
    clip: 'barrettes',
    top: '#17516d',
    accent: '#eb7849',
  }),
])()

// Regenerate a shareable design without online IDs or persistent state.
export function randomRecipe(family?: Family, seed?: string): Recipe {
  let state = 0
  for (const ch of seed ?? String(Math.random()))
    state = (Math.imul(state, 31) + ch.charCodeAt(0)) >>> 0
  function pick<T>(choices: readonly T[]) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return choices[Math.floor((state / 4294967296) * choices.length)]
  }
  const base = starter(family ?? pick(families))
  const scheme = starter(pick(families))
  const variations = [-72, -50, -28, -12, 0, 16, 28, 40, 68, 85]
  const natural = [
    '#42241f',
    '#673822',
    '#925235',
    '#bb784e',
    '#c89166',
    '#dc9c77',
    '#edbc98',
    '#f6d1ad',
  ]
  const colors = ['#332737', '#532d24', '#c06031', '#be9968', '#eee6dc', '#7c559e', '#225576']
  const human = base.family === 'person' || base.family === 'elf'
  return {
    ...base,
    ...(human
      ? {
          age: pick(variations),
          jaw: pick(variations),
          eyeTilt: pick(variations),
          lipSize: pick(variations),
          noseSize: pick(variations),
          browArch: pick(variations),
          earrings: pick(earrings),
          clip: pick(clips),
          ...pick(makeupLooks).settings,
          faceWidth: pick(variations),
          facialHair: pick(['none', 'none', 'none', 'beard', 'moustache'] as const),
          freckles: pick([true, false]),
        }
      : {}),
    ...(!isCreature(base.family) ? { shoulders: pick(variations), hips: pick(variations) } : {}),
    skin: base.family === 'person' ? pick(natural) : pick([base.skin, base.skin, scheme.skin]),
    hair: isCreature(base.family) ? 'none' : pick([base.hair, base.hair, ...hairstyles]),
    hairColor: pick(colors),
    outfit: pick(outfits),
    glasses: !isCreature(base.family) && pick([false, false, true]),
    iris: pick(['#244151', '#356e68', '#7b3b60', '#563727', '#389cab']),
    top: scheme.top,
    bottom: scheme.bottom,
    shoes: scheme.shoes,
    accent: scheme.accent,
    build: pick(variations),
    height: pick(variations),
    headSize: pick(variations),
    eyeSize: pick(variations),
    earSize: pick(variations),
  }
}
