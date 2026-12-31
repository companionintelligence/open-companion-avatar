import { expect, it } from 'vitest'
import { people, isRecipe } from './recipes'
import { fitBuild } from './portraitBuild'
import type { Photo } from './humanMask'

// Upright silhouettes at known angles with deliberately separate arm blobs.
// A side view must contribute depth, not be mistaken for another front.
function view(index: number, full: boolean, count: number): Photo {
  const width = 256,
    height = 420
  const alpha = new Uint8Array(width * height)
  const a = (index * 2 * Math.PI) / count
  for (let row = 0; row < 400; row++) {
    const y = row / 400
    const at = width * (409 - row) + width / 2
    const front = full ? 0.227 : 0.159
    const depth = full ? 0.175 : 0.116
    const span =
      y > 0.84
        ? 0.102
        : y < 0.45
          ? 0.14
          : Math.hypot(Math.cos(a) * front, Math.sin(a) * depth) + (y > 0.73 ? 0.012 : 0)
    const r = Math.round(200 * span)
    alpha.fill(255, at - r, at + r)
    if (y > 0.48 && y < 0.74) alpha.fill(255, at + 65, at + 75)
  }
  return {
    alpha,
    pixels: { width, height, data: new Uint8ClampedArray(width * height * 4) } as ImageData,
  }
}

it('uses opposing views to estimate body shape while preserving a detailed head, outfit and accessories', () => {
  const start = structuredClone(people[1].recipe)
  const measure = (full: boolean) =>
    fitBuild(
      start,
      Array.from({ length: 8 }, (_, i) => view(i, full, 8)),
    )
  const small = measure(false),
    large = measure(true)
  expect(large.recipe.build).toBeGreaterThan(small.recipe.build + 20)
  for (const { recipe, views, after, before } of [large, small]) {
    expect(views).toBe(8)
    expect(after).toBeLessThan(before)
    expect(isRecipe(recipe)).toBe(true)
    expect(recipe.portrait).toEqual(start.portrait)
    expect(recipe.hairColor).toBe(start.hairColor)
  }
  expect(start).toEqual(people[1].recipe)
})
it('accepts a single front silhouette and refuses missing masks or ambiguous partial turns', () => {
  const start = people[0].recipe
  expect(fitBuild(start, [view(0, true, 1)]).views).toBe(1)
  const missing = view(0, false, 1)
  missing.alpha.fill(0)
  expect(() => fitBuild(start, [missing])).toThrow()
  expect(() => fitBuild(start, [view(0, true, 2), view(1, true, 2)])).toThrow()
})
