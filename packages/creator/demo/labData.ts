import { isRecipe, people, shoeStyle, type Recipe } from '../src/recipes'

export const kinds = ['hair', 'outfit', 'shoes', 'pose'] as const
export const templates = ['classic', 'studio', 'lineup', 'outfit', 'render'] as const
export const poses = ['stand', 'walk', 'wave', 'reference'] as const
export const lights = ['paper', 'slate', 'sunset', 'night'] as const
export type Kind = (typeof kinds)[number]
export type Layout = (typeof templates)[number]
export type Shot = {
  pose: (typeof poses)[number]
  arms: number[]
  look: (typeof lights)[number]
  notes: string
  angle: number
  expression: 'neutral' | 'smile' | 'surprise'
}
export type Character = {
  name: string
  bio: string
  tags: string
  refs: string[]
  recipe: Recipe
  shot: Shot
}
type Item = {
  id: string
  layout?: Layout
  kind: Kind | 'character' | 'print'
  character: Character
  picture: string
}
export type Library = { version: 1; items: Item[] }
export const sample = (recipe: Recipe): Character => ({
  name:
    people.find((p) => JSON.stringify(p.recipe) === JSON.stringify(recipe))?.name ??
    'New character',
  bio: '',
  tags: '',
  refs: [],
  recipe,
  shot: { pose: 'stand', arms: [], look: 'paper', angle: -14, expression: 'neutral', notes: '' },
})
export function footwear(r: Recipe) {
  return shoeStyle(r.portrait!)
}
export function useItem(c: Character, item: Pick<Item, 'kind' | 'character'>): Character {
  const source = item.character,
    a = source.recipe,
    p = a.portrait!
  const recipe = structuredClone(c.recipe)
  const q = recipe.portrait!
  switch (item.kind) {
    case 'hair':
      q.cut = p.cut
      recipe.hairColor = a.hairColor
      break
    case 'outfit':
      q.look = p.look
      recipe.top = a.top
      recipe.bottom = a.bottom
      q.footwear = footwear(a)
      recipe.shoes = a.shoes
      break
    case 'shoes':
      q.footwear = footwear(a)
      recipe.shoes = a.shoes
      break
    case 'pose':
      return {
        ...c,
        shot: {
          ...c.shot,
          pose: source.shot.pose,
          arms: source.shot.arms.slice(),
          expression: source.shot.expression,
        },
      }
    default:
      return structuredClone(source)
  }
  return { ...c, recipe }
}
// Match the data saved, rendered and exported to what applying the asset copies.
// Always start from the same built-in mannequin, including its unfitted head.
export function assetCharacter(c: Character, kind: Kind) {
  const neutral = sample(structuredClone(people[0].recipe))
  const result = useItem(neutral, { character: c, kind })
  const p = result.recipe.portrait!
  result.name = {
    pose: result.shot.pose,
    outfit: p.look,
    hair: p.cut,
    shoes: footwear(result.recipe),
  }[kind]
  return result
}

// Old libraries may contain a full portrait in a pose thumbnail. Drop the
// picture on migration. The pose can be reapplied and rendered again locally.
const emptyPreview =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
function image(s: unknown) {
  return (
    typeof s === 'string' &&
    s.length < 2800000 &&
    /^data:image\/(jpeg|webp|png);base64,[a-zA-Z0-9+/]+={0,2}$/.test(s)
  )
}
function valid(c: Character) {
  const s = c?.shot
  return (
    c &&
    s &&
    [c.name, c.bio, c.tags, s.notes].every((v) => typeof v === 'string' && v.length <= 520) &&
    Array.isArray(c.refs) &&
    c.refs.length <= 6 &&
    c.refs.every(image) &&
    isRecipe(c.recipe) &&
    !!c.recipe.portrait &&
    lights.includes(s.look) &&
    poses.includes(s.pose) &&
    ['neutral', 'smile', 'surprise'].includes(s.expression) &&
    Number.isFinite(s.angle) &&
    Math.abs(s.angle) <= 180 &&
    Array.isArray(s.arms) &&
    (s.arms.length === 12 || (!s.arms.length && s.pose !== 'reference')) &&
    s.arms.every((v) => Number.isFinite(v) && Math.abs(v) < 4)
  )
}
export function readLibrary(value: unknown): Library {
  const lib = value as Library
  const ids = new Set<string>()
  if (
    lib?.version !== 1 ||
    !Array.isArray(lib.items) ||
    lib.items.length > 150 ||
    !lib.items.every((i: Item) => {
      if (
        !i ||
        (i.layout !== undefined && !templates.includes(i.layout)) ||
        !valid(i.character) ||
        !image(i.picture) ||
        typeof i.id !== 'string' ||
        !/^[a-z\d-]{1,70}$/i.test(i.id) ||
        ids.has(i.id) ||
        ![...kinds, 'character', 'print'].includes(i.kind)
      )
        return false
      ids.add(i.id)
      return true
    })
  )
    throw Error('Choose a Character lab library with valid local pictures and recipes.')
  return {
    version: 1,
    items: lib.items.map((item) => {
      const { id, kind, picture } = item
      if (kind === 'character' || kind === 'print') return item
      const character = assetCharacter(item.character, kind)
      const clean = JSON.stringify(character) === JSON.stringify(item.character)
      return { id, kind, character, picture: clean ? picture : emptyPreview }
    }),
  }
}
export function addItem(
  lib: Library,
  c: Character,
  picture: string,
  kind: Item['kind'],
  id?: string,
  layout?: Layout,
) {
  const character =
    kind === 'character' || kind === 'print' ? structuredClone(c) : assetCharacter(c, kind)
  if (kind === 'print') character.refs = []
  const items = [
    { id: id ?? crypto.randomUUID(), character, picture, kind, layout },
    ...lib.items.filter((x) => x.id !== id),
  ]
  if (items.length > 150)
    throw Error('Library full. Back up and remove some entries before adding more.')
  if (JSON.stringify(items).length > 48 * 1024 ** 2)
    throw Error('Library exceeds 48 MB. Back up and remove some items first.')
  return readLibrary({ version: 1, items })
}

// User-initiated saves only. Never store an upload merely because it was previewed.
export function storage() {
  let database: Promise<IDBDatabase> | undefined
  function open() {
    return (database ??= new Promise((ok, fail) => {
      const req = indexedDB.open('avatar-workshop.lab', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('library')
      req.onsuccess = () => ok(req.result)
      req.onerror = () => fail(req.error)
    }))
  }
  return async (value?: Library) => {
    const db = await open()
    return new Promise<Library>((ok, fail) => {
      const tx = db.transaction('library', value ? 'readwrite' : 'readonly')
      const store = tx.objectStore('library')
      const req = value ? store.put(value, 1) : store.get(1)
      tx.oncomplete = () => {
        try {
          ok(value ?? readLibrary(req.result ?? { version: 1, items: [] }))
        } catch (e) {
          fail(e)
        }
      }
      tx.onabort = () => fail(tx.error)
    })
  }
}
export function filterItems(library: Library, kind: Item['kind'], query: string) {
  return library.items.filter((i) => {
    const r = i.character.recipe
    const text = [
      i.character.name,
      i.character.tags,
      i.character.bio,
      i.character.shot.pose,
      r.portrait?.cut,
      r.portrait?.look,
      footwear(r),
    ]
      .join(' ')
      .toLowerCase()
    return (
      i.kind === kind &&
      query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .every((q) => text.includes(q))
    )
  })
}
export function inferScene(text: string) {
  if (/night|moon|dark|noir|夜|黑/.test(text)) return 'night'
  if (/sun|gold|dusk|warm|orange|peach|暖|夕|金/.test(text)) return 'sunset'
  if (/blue|slate|grey|gray|cool|mist|灰|蓝/.test(text)) return 'slate'
  if (/white|paper|bright|light|白/.test(text)) return 'paper'
}
