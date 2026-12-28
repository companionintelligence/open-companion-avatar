import { materials, outfits, isCreature, type Recipe } from './types'

export type Triple = [number, number, number]
const slots = ['head', 'neck', 'chest', 'back', 'torso', 'waist', 'leftHand', 'rightHand'] as const
const shapes = ['box', 'orb', 'cylinder', 'cone', 'ring', 'mesh'] as const
export type PackPart = {
  slot: (typeof slots)[number]
  shape: (typeof shapes)[number]
  offset: Triple
  size: Triple
  rotate: Triple
  color: string
  material?: Recipe['material']
  vertices?: Triple[]
  triangles?: Triple[]
}
export type WorkshopPack = {
  version: 1
  rig: 'workshop-biped'
  name: string
  author: string
  license: 'MIT' | 'CC0-1.0' | 'CC-BY-4.0'
  source: string
  wardrobe?: Required<Pick<Recipe, 'outfit' | 'material' | 'top' | 'bottom' | 'shoes' | 'accent'>>
  parts: PackPart[]
}

const exact = (v: object, required: string[], optional: string[] = []) =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  required.every((k) => Object.hasOwn(v, k)) &&
  Object.keys(v).every((k) => required.includes(k) || optional.includes(k))
const hex = (s: string) => typeof s === 'string' && /^#[a-f0-9]{6}$/i.test(s)
const label = (s: string) =>
  typeof s === 'string' &&
  s.length <= 100 &&
  s.trim().length > 0 &&
  /^[\p{L}\p{N}\p{M} ._@(),'&+-]+$/u.test(s)
const triple = (v: unknown, min: number, max: number): v is Triple =>
  Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n) && n >= min && n <= max)
function partValid(p: PackPart) {
  if (
    !exact(
      p,
      ['shape', 'slot', 'offset', 'size', 'rotate', 'color'],
      ['material', 'vertices', 'triangles'],
    ) ||
    !slots.includes(p.slot) ||
    !shapes.includes(p.shape) ||
    !triple(p.offset, -0.8, 0.8) ||
    !triple(p.size, 0.001, 1.5) ||
    !triple(p.rotate, -360, 360) ||
    !(hex(p.color) || ['top', 'bottom', 'accent', 'shoes'].includes(p.color)) ||
    (p.material !== undefined && !materials.includes(p.material))
  )
    return false
  if (p.shape !== 'mesh') return p.vertices === undefined && p.triangles === undefined
  const v = p.vertices,
    t = p.triangles
  if (
    !Array.isArray(v) ||
    v.length < 3 ||
    v.length > 1024 ||
    !v.every((x) => triple(x, -1, 1)) ||
    !Array.isArray(t) ||
    !t.length ||
    t.length > 2048
  )
    return false
  return t.every((ids) => {
    if (!triple(ids, 0, v.length - 1) || !ids.every(Number.isInteger)) return false
    const [a, b, c] = ids.map((i) => v[i])
    const cross = a.map((_, i) => {
      const j = (i + 1) % 3
      return (b[i] - a[i]) * (c[j] - a[j]) - (b[j] - a[j]) * (c[i] - a[i])
    })
    return Math.hypot(...cross) > 1e-6
  })
}

export function isPack(data: unknown): data is WorkshopPack {
  const p = data as WorkshopPack
  if (
    !exact(p, ['version', 'rig', 'name', 'author', 'license', 'source', 'parts'], ['wardrobe']) ||
    p.version !== 1 ||
    p.rig !== 'workshop-biped' ||
    ![p.author, p.name, p.source].every(label) ||
    !['MIT', 'CC0-1.0', 'CC-BY-4.0'].includes(p.license) ||
    !Array.isArray(p.parts) ||
    p.parts.length > 32 ||
    !p.parts.every(partValid)
  )
    return false

  return (
    (p.wardrobe === undefined ? p.parts.length > 0 : validWardrobe(p.wardrobe)) &&
    bytes(p) <= maxBytes
  )
}

const maxBytes = 128 * 1024
export const maxPacks = 8
type Wardrobe = NonNullable<WorkshopPack['wardrobe']>
export type PackStack = {
  version: 1
  rig: 'workshop-biped'
  packs: WorkshopPack[]
  disabledPacks?: number[]
}

function validWardrobe(w: Wardrobe) {
  return (
    exact(w, ['outfit', 'top', 'bottom', 'shoes', 'accent', 'material']) &&
    outfits.includes(w.outfit) &&
    materials.includes(w.material) &&
    [w.top, w.bottom, w.shoes, w.accent].every(hex)
  )
}
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

/** All original packs, including disabled ones. Index zero stays in the original v1 field. */
export function packsFor(r: Recipe): WorkshopPack[] {
  return r.pack ? [r.pack, ...(r.layers ?? [])] : []
}
export function stackFor(r: Recipe): PackStack {
  return {
    version: 1,
    rig: 'workshop-biped',
    packs: packsFor(r),
    ...(r.disabledPacks?.length ? { disabledPacks: [...r.disabledPacks] } : {}),
  }
}

function validIndexes(ids: number[] | undefined, n: number) {
  return (
    ids === undefined ||
    (Array.isArray(ids) &&
      ids.length <= n &&
      new Set(ids).size === ids.length &&
      ids.every((i) => Number.isInteger(i) && i >= 0 && i < n))
  )
}
function validStack(stack: PackStack) {
  if (
    !exact(stack, ['version', 'rig', 'packs'], ['disabledPacks']) ||
    stack.version !== 1 ||
    stack.rig !== 'workshop-biped' ||
    !Array.isArray(stack.packs) ||
    !stack.packs.length ||
    stack.packs.length > maxPacks ||
    !validIndexes(stack.disabledPacks, stack.packs.length) ||
    !Array.from(stack.packs).every(isPack)
  )
    return false
  // The single-pack format keeps the full original byte budget. Reserve space
  // for every switch in a shared stack, so toggling can never break re-import.
  return (
    stack.packs.length === 1 ||
    bytes({ ...stack, disabledPacks: stack.packs.map((_, i) => i) }) <= maxBytes
  )
}
export function validRecipePacks(r: Recipe) {
  if (r.pack === undefined)
    return r.layers === undefined && r.disabledPacks === undefined && r.packBase === undefined
  if (
    !r.pack ||
    isCreature(r.family) ||
    (r.layers !== undefined && (!Array.isArray(r.layers) || r.layers.length >= maxPacks)) ||
    (r.packBase !== undefined && !validWardrobe(r.packBase))
  )
    return false
  const packs = packsFor(r)
  return (
    validStack({ version: 1, rig: 'workshop-biped', packs, disabledPacks: r.disabledPacks }) &&
    (r.packBase === undefined || packs.some((p) => p.wardrobe))
  )
}
export function packCredit(pack: WorkshopPack) {
  return [pack.name, pack.author, pack.source, pack.license].join(' · ')
}
// Even a disabled layer is shipped inside the editable scene extras.
export function creditForPacks(r: Recipe) {
  return packsFor(r).map(packCredit).join(' / ')
}
/** Internal render view only. Always distribute the original, credited layers. */
export function combinedPack(r: Recipe): WorkshopPack | undefined {
  const visible = packsFor(r).filter((_, i) => !r.disabledPacks?.includes(i))
  if (visible.length < 2) return visible[0]
  return { ...visible[0], parts: visible.flatMap((p) => p.parts) }
}
function wardrobeFor({ outfit, material = 'woven', top, bottom, shoes, accent }: Recipe): Wardrobe {
  return { outfit, material, top, bottom, shoes, accent }
}
export function outfitPack(r: Recipe, name: string, author: string, license: string): WorkshopPack {
  if (isCreature(r.family) || r.pack)
    throw new Error('Start with a biped and remove any packs before sharing an outfit.')
  const draft = {
    version: 1,
    rig: 'workshop-biped',
    name: name.trim(),
    author: author.trim(),
    license,
    source: 'Avatar Workshop outfit editor',
    wardrobe: wardrobeFor(r),
    parts: [],
  }
  if (!isPack(draft))
    throw new Error('Choose a license and enter a pack name and credit without links.')
  return draft
}

type Layer = { pack: WorkshopPack; enabled: boolean }
function layersFor(r: Recipe): Layer[] {
  return packsFor(r).map((pack, i) => ({ pack, enabled: !r.disabledPacks?.includes(i) }))
}
function wardrobeLayer(layers: Layer[]) {
  for (let i = layers.length - 1; i >= 0; i--) {
    const { enabled, pack } = layers[i]
    if (enabled && pack.wardrobe) return pack
  }
}
function applyLayers(r: Recipe, layers: Layer[], replace = false): Recipe {
  const next = { ...r }
  delete next.pack
  delete next.layers
  delete next.disabledPacks
  delete next.packBase
  if (!layers.length) return next
  if (isCreature(r.family)) throw new Error('This pack requires a Workshop biped.')
  const [first, ...others] = layers.map((layer) => layer.pack)
  next.pack = first
  if (others.length) next.layers = others
  const disabled = layers.flatMap(({ enabled }, i) => (enabled ? [] : [i]))
  if (disabled.length) next.disabledPacks = disabled
  const before = wardrobeLayer(layersFor(r)),
    after = wardrobeLayer(layers)
  if (layers.some((layer) => layer.pack.wardrobe)) {
    next.packBase = (!replace && r.packBase) || wardrobeFor(r)
    // Changing accessories or moving a disabled layer must preserve hand edits.
    if (after !== before) Object.assign(next, after?.wardrobe ?? next.packBase)
  }
  if (!validRecipePacks(next))
    throw new Error('Use up to ' + maxPacks + ' valid packs totaling 128 KiB or less.')
  return next
}

/** Append a pack. Passing undefined clears the whole stack and keeps the current outfit. */
export function withPack(r: Recipe, pack?: WorkshopPack): Recipe {
  if (pack === undefined) return applyLayers(r, [])
  if (!isPack(pack)) throw new Error('Choose a valid Workshop pack.')
  const layers = layersFor(r)
  const previous = layers.find((layer) => samePack(layer.pack, pack))
  if (previous) previous.enabled = true
  else layers.push({ pack: structuredClone(pack), enabled: true })
  return applyLayers(r, layers)
}
export function samePack(a: WorkshopPack, b: WorkshopPack) {
  return (
    a === b ||
    (a.name === b.name && a.author === b.author && JSON.stringify(a) === JSON.stringify(b))
  )
}
export function editPack(
  r: Recipe,
  index: number,
  action: 'up' | 'down' | 'toggle' | 'remove',
): Recipe {
  const layers = layersFor(r)
  if (!Number.isInteger(index) || !layers[index]) throw new Error('Choose an existing pack.')
  if (action === 'toggle') layers[index].enabled = !layers[index].enabled
  else if (action === 'remove') layers.splice(index, 1)
  else {
    const to = index + (action === 'up' ? -1 : 1)
    if (!layers[to]) return r
    layers.splice(to, 0, layers.splice(index, 1)[0])
  }
  return applyLayers(r, layers)
}

async function readData(file: File): Promise<unknown> {
  if (file.size > maxBytes) throw new Error('Choose a pack no larger than 128 KiB.')
  try {
    return JSON.parse(await file.text())
  } catch {
    throw new Error('Choose a Workshop pack in JSON format.')
  }
}
const invalidPack = 'Incompatible pack. Check the biped rig, part limits, author and license.'
export async function readPack(file: File): Promise<WorkshopPack> {
  const data = await readData(file)
  if (!isPack(data)) throw new Error(invalidPack)
  return data
}
/** A single pack adds a layer. A shared stack replaces the current stack. */
export async function importPacks(r: Recipe, file: File): Promise<Recipe> {
  const data = await readData(file)
  if (isPack(data)) return withPack(r, data)
  const stack = data as PackStack
  if (!validStack(stack)) throw new Error(invalidPack)
  return applyLayers(
    r,
    stack.packs.map((pack, i) => ({ pack, enabled: !stack.disabledPacks?.includes(i) })),
    true,
  )
}

function part(
  slot: PackPart['slot'],
  shape: PackPart['shape'],
  offset: Triple,
  size: Triple,
  color: string,
  rotate: Triple = [0, 0, 0],
  material?: Recipe['material'],
): PackPart {
  return { slot, shape, offset, size, color, rotate, ...(material ? { material } : {}) }
}
const origin = {
  version: 1,
  rig: 'workshop-biped',
  author: 'Avatar Workshop contributors',
  source: 'Avatar Workshop starter collection',
  license: 'MIT',
} as const
// Allow the standalone cloth runtime to import validation without the catalog.
export const examplePacks: readonly WorkshopPack[] =
  /* @__PURE__ */ ((): readonly WorkshopPack[] => [
    {
      ...origin,
      name: 'Alpine courier',
      wardrobe: {
        outfit: 'jacket',
        material: 'woven',
        top: '#2f5866',
        bottom: '#2c3649',
        shoes: '#7c4031',
        accent: '#ffbc57',
      },
      parts: [
        part('back', 'box', [0, -0.014, -0.066], [0.335, 0.344, 0.126], '#b9592d'),
        part('back', 'box', [0, 0.082, -0.095], [0.348, 0.127, 0.1], '#d9783b'),
        part('back', 'box', [0, -0.082, -0.116], [0.23, 0.122, 0.062], '#dc8340'),
        part('neck', 'orb', [0, 0.015, 0], [0.348, 0.13, 0.312], '#bc3837'),
        part('neck', 'orb', [0, 0.052, 0], [0.32, 0.083, 0.298], '#e65639'),
        part('chest', 'box', [0.087, 0.006, 0.021], [0.094, 0.255, 0.05], '#d84539', [2, 0, 9]),
        ...[-0.059, -0.034].map((y) =>
          part('chest', 'box', [0.1, y - 0.04, 0.05], [0.093, 0.013, 0.008], 'accent', [2, 0, 9]),
        ),
        ...[-1, 1].flatMap((s) => [
          part('chest', 'box', [s * 0.134, 0.036, -0.028], [0.031, 0.24, 0.039], '#713927', [
            -8,
            0,
            -s * 8,
          ]),
          part(
            'back',
            'box',
            [s * 0.105, 0.055, -0.153],
            [0.04, 0.055, 0.015],
            'accent',
            [0, 0, 0],
            'metal',
          ),
        ]),
      ],
    },
    {
      ...origin,
      name: 'Solstice regalia',
      wardrobe: {
        outfit: 'tunic',
        material: 'satin',
        top: '#452767',
        bottom: '#252139',
        shoes: '#46314a',
        accent: '#ffcb61',
      },
      parts: [
        part(
          'head',
          'cylinder',
          [0, 0.183, 0],
          [0.416, 0.062, 0.416],
          'accent',
          [0, 0, 0],
          'metal',
        ),
        ...Array.from({ length: 9 }, (_, i) => {
          const a = (i * Math.PI * 2) / 9
          return part(
            'head',
            'cone',
            [Math.sin(a) * 0.188, 0.248, Math.cos(a) * 0.188],
            [0.079, i === 0 ? 0.155 : 0.109, 0.074],
            'accent',
            [0, 0, 0],
            'metal',
          )
        }),
        part(
          'head',
          'orb',
          [0, 0.199, 0.207],
          [0.045, 0.065, 0.026],
          '#52f5cc',
          [0, 0, 0],
          'satin',
        ),
        part(
          'chest',
          'ring',
          [0, 0.064, 0.02],
          [0.104, 0.104, 0.036],
          'accent',
          [0, 0, 0],
          'metal',
        ),
        part(
          'chest',
          'orb',
          [0, 0.064, 0.02],
          [0.069, 0.069, 0.036],
          '#21bda7',
          [0, 0, 0],
          'satin',
        ),
      ],
    },
    {
      ...origin,
      name: 'Studio headphones',
      parts: [
        part('head', 'ring', [0, 0.026, 0], [0.563, 0.537, 0.117], '#272238'),
        ...[-1, 1].flatMap((s) => [
          part('head', 'orb', [s * 0.236, 0.006, 0], [0.116, 0.224, 0.202], '#28233c'),
          part(
            'head',
            'cylinder',
            [s * 0.29, 0.008, 0],
            [0.165, 0.037, 0.165],
            'accent',
            [0, 0, 90],
            'metal',
          ),
          part('head', 'cylinder', [s * 0.314, 0.008, 0], [0.128, 0.016, 0.128], 'top', [0, 0, 90]),
          part('head', 'orb', [s * 0.327, 0.008, 0], [0.015, 0.055, 0.055], 'accent'),
        ]),
      ],
    },
  ])()
