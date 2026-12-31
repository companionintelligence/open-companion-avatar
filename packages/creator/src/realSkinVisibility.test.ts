import { BufferGeometry, Float32BufferAttribute, Scene } from 'three'
import { expect, it } from 'vitest'
import { humanForm } from './realBody'
import { people } from './portraits'
import { refineHead } from './realSurface'
import { bakeSkinVisibility } from './realSkinVisibility'

it('casts a soft warm contact shadow without tinting flat, back-facing or distant skin', () => {
  // Five points on horizontal skin. Two coincident samples at a UV cut,
  // one farther from the blocker, one away from the face and one behind.
  const p = [0, 0, 0, 0, 0, 0, 0.012, 0, 0, 0.12, 0, 0, 0, 0, 0]
  const n = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0]
  const g = new BufferGeometry()
  p.push(-0.006, 0.01, -0.006, 0.006, 0.01, -0.006, 0, 0.01, 0.012)
  n.push(0, -1, 0, 0, -1, 0, 0, -1, 0)
  g.setAttribute('position', new Float32BufferAttribute(p, 3))
  g.setAttribute('normal', new Float32BufferAttribute(n, 3))
  const tint = new Float32BufferAttribute(new Float32Array(p.length).fill(1), 3)
  g.setAttribute('color', tint)
  g.setIndex([5, 6, 7])
  bakeSkinVisibility(g, 0)
  expect(tint.getX(0)).toBeLessThan(0.96)
  expect(tint.getY(0)).toBeLessThan(tint.getX(0))
  expect(tint.getX(0)).toBe(tint.getX(1))
  expect(tint.getX(2)).toBeGreaterThan(tint.getX(0))
  expect(tint.getX(2)).toBeLessThan(1)
  expect(tint.getX(3)).toBe(1)
  expect(tint.getX(4)).toBe(1)
  expect(tint.getX(5)).toBe(1)
  tint.array.fill(1)
  g.setIndex([5, 7, 6])
  bakeSkinVisibility(g, 0)
  expect(tint.array.every((n) => n === 1)).toBe(true)
  g.dispose()
})

it('preserves visibility across UV cuts on a detailed human and leaves the body unchanged', () => {
  const { body, points } = humanForm(new Scene(), people[2].recipe)
  const { geometry, ids } = body()
  const eyeY = points[13606 * 3 + 1]
  geometry.morphAttributes.position = []
  geometry.setAttribute(
    'color',
    new Float32BufferAttribute(new Float32Array(ids.length * 3).fill(1), 3),
  )
  refineHead(geometry, eyeY)
  const { color, position } = geometry.attributes
  const seen = new Map<number, number>()
  let seams = 0
  let shaded = 0
  for (let i = 0; i < ids.length; i++) {
    const value = color.getY(i)
    if (position.getY(i) < eyeY - 0.14 && value !== 1) throw Error('Changed torso or limbs')
    if (value < 0.95) shaded++
    if (seen.has(ids[i])) {
      seams++
      expect(value).toBe(seen.get(ids[i]))
    }
    seen.set(ids[i], value)
  }
  expect(seams).toBeGreaterThan(0)
  expect(shaded).toBeGreaterThan(300)
  expect(color.array.every((v) => v > 0 && v <= 1)).toBe(true)
  geometry.dispose()
})
