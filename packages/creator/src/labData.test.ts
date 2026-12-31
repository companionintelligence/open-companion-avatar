import { describe, it, expect } from 'vitest'
import { isRecipe, people, shoeStyle } from './recipes'
import { armVectors } from '../demo/labReference'
import {
  addItem,
  filterItems,
  inferScene,
  readLibrary,
  sample,
  useItem,
  type Library,
} from '../demo/labData'

const snapshot = 'data:image/jpeg;base64,/9j/2Q=='
const model = () => sample(structuredClone(people[0].recipe))
const library = (): Library => ({ version: 1, items: [] })
describe('Character lab local library', () => {
  it('accepts existing recipes and allows a separate shoe choice', () => {
    for (const { recipe: r } of people) {
      const p = r.portrait!
      expect(isRecipe(r)).toBe(true)
      expect(shoeStyle(p)).toBe(
        ['tailoring', 'skirt', 'shirt'].includes(p.look) ? 'dress' : 'casual',
      )
      for (const [footwear, valid] of [
        ['dress', true],
        ['casual', true],
        ['other', false],
        ['', false],
        [null, false],
      ]) {
        expect(isRecipe({ ...r, portrait: { ...p, footwear } })).toBe(valid)
      }
    }
  })
  it('keeps reference photos private to the saved character and merges only the selected asset', () => {
    const a = model()
    a.refs = [snapshot]
    a.tags = 'Ivory blue'
    a.recipe.portrait!.footwear = 'dress'
    const person = addItem(library(), a, snapshot, 'character')
    const saved = addItem(person, a, snapshot, 'outfit')
    const asset = saved.items[0]
    const b = sample(structuredClone(people[1].recipe))
    const result = useItem(b, asset)
    expect(result.recipe.portrait!.look).toBe(a.recipe.portrait!.look)
    expect(result.recipe.portrait!.cut).toBe(b.recipe.portrait!.cut)
    expect(result.recipe.portrait!.footwear).toBe('dress')
    expect(asset.character.refs).toEqual([])
    expect(saved.items[1].character.refs).toEqual([snapshot])
    expect(
      filterItems(readLibrary(JSON.parse(JSON.stringify(saved))), 'outfit', 'DRESS'),
    ).toHaveLength(1)
    const updated = addItem(saved, b, snapshot, 'character', person.items[0].id)
    expect(updated.items).toHaveLength(2)
    expect(updated.items[0].character.refs).toEqual([])
    expect(saved.items[1].character.refs).toHaveLength(1)
  })
  it('limits new and legacy assets to fields applied by useItem and discards old identifiable previews', () => {
    const donor = model()
    donor.name = donor.tags = donor.bio = donor.shot.notes = 'private'
    donor.recipe = structuredClone(people[2].recipe)
    donor.refs = [snapshot]
    donor.shot.pose = 'wave'
    for (const kind of ['pose', 'hair', 'outfit', 'shoes'] as const) {
      const saved = addItem(library(), donor, snapshot, kind)
      const safe = saved.items[0]
      expect(JSON.stringify(safe.character)).not.toContain('private')
      expect(safe.character.refs).toEqual([])
      const legacy = { ...safe, character: donor, picture: snapshot }
      const restored = readLibrary({ version: 1, items: [legacy] }).items[0]
      expect(restored.character).toEqual(safe.character)
      expect(restored.picture).not.toBe(snapshot)
      expect(useItem(model(), restored)).toEqual(useItem(model(), legacy))
      expect(filterItems(saved, kind, 'private')).toHaveLength(0)
    }
  })
  it('rejects remote photos, unsupported layouts and invalid pose snapshots before import', () => {
    const saved = addItem(library(), model(), snapshot, 'print', undefined, 'studio')
    expect(() => readLibrary({ ...saved, items: [...saved.items, ...saved.items] })).toThrow()
    const item = saved.items[0]
    for (const bad of [
      { picture: 'https://example.org/image.jpg' },
      { layout: 'hidden' },
      { kind: 'unknown' },
      { character: { ...item.character, refs: ['data:image/svg+xml;base64,AAA='] } },
    ]) {
      expect(() => readLibrary({ ...saved, items: [{ ...item, ...bad }] })).toThrow()
    }
    item.character.shot.pose = 'reference'
    expect(() => readLibrary(saved)).toThrow()
  })
  it('derives front-facing limb direction from 3D joints and skips hidden wrists', () => {
    const m = Array.from({ length: 17 }, () => ({ x: 0, y: 0, z: 0, visibility: 1 }))
    m[13].x = 0.3
    m[14].x = -0.3
    m[15].x = 0.3
    m[15].z = -0.25
    m[16].x = -0.3
    m[16].y = 0.25
    expect(armVectors(m)).toEqual([1, 0, 0, -1, 0, 0, 0, 0, 1, 0, -1, 0])
    m[16].visibility = 0.18
    expect(armVectors(m)).toEqual([])
    expect(inferScene('warm dusk')).toBe('sunset')
    expect(inferScene('夜景')).toBe('night')
  })
})
