import { expect, it, describe } from 'vitest'
import { estimateIris } from './portraitIris'
import { portraitRelief, skinField } from './realSkin'
import { people, isRecipe } from './recipes'
import { addItem, sample } from '../demo/labData'

describe('personal surface', () => {
  it('samples iris pigment while ignoring white catchlights, black pupils and oblique eyes', () => {
    const data = new Uint8ClampedArray(100 * 100 * 4)
    for (let y = 0; y < 100; y++)
      for (let x = 0; x < 100; x++) {
        const r = Math.hypot(x + 0.5 - 50, y + 0.5 - 50)
        data.set(
          x === 56 || r > 9 ? [255, 255, 255, 255] : r < 5 ? [0, 0, 0, 255] : [91, 127, 138, 255],
          4 * (100 * y + x),
        )
      }
    const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }))
    landmarks[469].x = 0.6
    landmarks[471].x = 0.4
    landmarks[159].y = 0.41
    landmarks[145].y = 0.59
    const view = {
      image: { data, width: 100, height: 100 } as ImageData,
      landmarks,
      direction: { x: 0, y: 0, z: 1 },
    }
    expect(estimateIris([view])).toBe('#5b7f8a')
    expect(estimateIris([{ ...view, direction: { x: 0.8, y: 0, z: 0.6 } }])).toBeUndefined()
    landmarks[145].y = 0.42
    expect(estimateIris([view])).toBeUndefined()
  })
  it('keeps the shared skin immutable and limits photo bump to seen skin', () => {
    const n = 524 * 436,
      patch = new Uint8ClampedArray(n * 4)
    const i = 524 * 230 + 174,
      base = skinField().relief
    const original = base[i]
    patch.fill(150)
    for (let k = 3; k < 4 * n; k += 4) patch[k] = 255
    patch[4 * (i + 3) + 3] = 0
    const a = portraitRelief(patch)
    expect(a[i]).toBe(original)
    patch[4 * (i + 3) + 3] = 255
    const b = portraitRelief(patch)
    patch.fill(136, 4 * i, 4 * i + 3)
    const c = portraitRelief(patch)
    expect(c[i]).toBeLessThan(b[i] - 0.05)
    expect(base[i]).toBe(original)
  })
  it('bounds a fitted recipe and keeps isolated assets free from the face patch', () => {
    const c = sample(structuredClone(people[2].recipe))
    const p = c.recipe.portrait!
    const header = new Uint8Array(40)
    header.set([
      137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 2, 12, 0, 0, 1, 180,
    ])
    p.identity = {
      version: 1,
      views: 4,
      offsets: Array(1404).fill(2),
      skin: {
        tone: [135, 111, 89],
        patch: 'data:image/png;base64,' + btoa(String.fromCharCode(...header)),
      },
    }
    expect(isRecipe(c.recipe)).toBe(true)
    const shape = {
      eyeSize: -100,
      eyeTilt: 1,
      mouth: -77,
      lipSize: 3,
      noseSize: 2,
      jaw: 0,
      bridge: 99,
      cheek: 0,
      faceWidth: 6,
    }
    p.identity = { ...p.identity, version: 2, proportions: shape }
    expect(isRecipe(c.recipe)).toBe(true)
    for (const invalid of [
      { ...shape, photo: 'private' },
      { ...shape, jaw: 101 },
      { ...shape, eyeTilt: 2.5 },
      {},
      null,
    ]) {
      const identity = { ...p.identity, proportions: invalid }
      expect(isRecipe({ ...c.recipe, portrait: { ...p, identity } })).toBe(false)
    }
    const pic = 'data:image/jpeg;base64,/9j/2Q=='
    for (const k of ['hair', 'pose', 'shoes', 'outfit', 'character'] as const) {
      const lib = addItem({ version: 1, items: [] }, c, pic, k)
      expect(!!lib.items[0].character.recipe.portrait?.identity).toBe(k === 'character')
    }
    p.identity.offsets[0] = 1261
    expect(isRecipe(c.recipe)).toBe(false)
    p.identity.offsets[0] = 0
    p.identity.views = 7
    expect(isRecipe(c.recipe)).toBe(false)
  })
})
