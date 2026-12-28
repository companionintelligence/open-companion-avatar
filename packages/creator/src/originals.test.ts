import { expect, it } from 'vitest'
import { SkinnedMesh } from 'three'
import {
  applyMakeup,
  createAvatar,
  disposeAvatar,
  faceDials,
  isRecipe,
  makeupLooks,
  newCharacter,
  originals
} from './index'

it('keeps original presets self-contained, including styled hair and jewelry', () => {
  expect(originals.length).toBeGreaterThanOrEqual(12)
  expect(new Set(originals.map((r) => r.name)).size).toBe(originals.length)
  for (const { recipe } of originals) {
    const data = JSON.parse(JSON.stringify(recipe))
    expect(isRecipe(data)).toBe(true)
    const scene = createAvatar(data)
    try {
      expect(scene.userData.avatarWorkshop).toEqual(recipe)
      expect(scene.getObjectByName('Hairstyle')).toBeInstanceOf(SkinnedMesh)
      if (recipe.earrings || recipe.clip || recipe.noseRing) {
        const gems = scene.getObjectByName('Jewelry') as SkinnedMesh
        expect(gems).toBeInstanceOf(SkinnedMesh)
        expect(gems.geometry.attributes.position.array.every(Number.isFinite)).toBe(true)
      }
    } finally {
      disposeAvatar(scene)
    }
  }
})

it('restores natural colors without clearing accessories or changing skin tone', () => {
  const base = { ...newCharacter('person'), earrings: 'stars' as const, noseRing: true }
  for (let i = 1; i < makeupLooks.length; i++) {
    const look = applyMakeup(base, i)
    expect(look.lipstick).toBeTruthy()
    expect(applyMakeup(look, 0)).toEqual(base)
    expect(isRecipe(look)).toBe(true)
  }
  for (const name of Object.keys(faceDials)) {
    expect(isRecipe({ ...base, [name]: -100 })).toBe(true)
    expect(isRecipe({ ...base, [name]: 101 })).toBe(false)
    expect(isRecipe({ ...base, [name]: NaN })).toBe(false)
  }
  for (const invalid of [
    { eyeliner: 1 },
    { earrings: [] },
    { lipstick: 'red' },
    { shadow: 'url(test)' },
    { clip: 44 },
    { blush: '#123' }
  ])
    expect(isRecipe({ ...base, ...invalid })).toBe(false)
})

it('changes geometry at both ends of every face dial and preserves animation maps', () => {
  const bounds = (k: string, value: number) => {
    const model = createAvatar({ ...newCharacter('person'), [k]: value })
    const part = model.getObjectByName(
      k === 'lipSize' ? 'Expression' : k === 'eyeTilt' || k === 'browArch' ? 'Eyes' : 'Face'
    ) as SkinnedMesh
    const points = part.geometry.attributes.position.array
    const map = part.morphTargetDictionary
    disposeAvatar(model)
    return { points, map }
  }
  for (const key of Object.keys(faceDials)) {
    const a = bounds(key, -100),
      b = bounds(key, 100)
    expect(a.map).toEqual(b.map)
    expect(a.points.some((v, i) => Math.abs(v - b.points[i]) > 0.0001)).toBe(true)
  }
})
