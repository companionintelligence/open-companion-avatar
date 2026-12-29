import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { headFiles } from '../avatar/orb/bodies/headFiles'
import { decodeSplats } from './gaussian'
import { readExpressions } from './localHeads'
import { preparePortrait, trimShoulders } from './portraitData'

const bytes = (file: string) =>
  Uint8Array.from(readFileSync(new URL('../../../../../..' + file, import.meta.url))).buffer

describe('mounted neural portrait on reduced detail or immersive displays', () => {
  it.each([...headFiles])('keeps every visible point, mouth and movement for %s', (_id, files) => {
    const original = decodeSplats(bytes(files[0]), 'splat')
    const expression = readExpressions(bytes(files[1]), original.count)
    const masked = trimShoulders(original)
    const full = preparePortrait(masked, expression)!
    const compact = preparePortrait(masked, expression, true)!
    expect(masked.colors).not.toBe(original.colors)
    expect(full.mouthStart).toBe(original.count)
    expect(compact.data.count).toBe(compact.mouthStart + 25)
    expect(compact.mouthStart).toBeLessThan(original.count * 0.9)
    expect(compact.motion.length).toBe(12 * 3 * compact.data.count)
    const visible = Array.from({ length: full.data.count }, (_, i) => i).filter((i) => full.data.colors[i * 4 + 3])
    expect(visible.length).toBe(compact.data.count)

    // Compare every element, including the jaw motion of the appended mouth.
    const matches = (from: ArrayLike<number>, to: Float32Array | Uint8Array, stride: number) =>
      to.every((value, index) => {
        const point = Math.floor(index / stride)
        const field = Math.floor(point / visible.length)
        const source = field * full.data.count + visible[point % visible.length]
        return value === from[source * stride + (index % stride)]
      })
    expect(matches(full.data.centers, compact.data.centers, 3)).toBe(true)
    expect(matches(full.data.scales, compact.data.scales, 3)).toBe(true)
    expect(matches(full.data.rotations, compact.data.rotations, 4)).toBe(true)
    expect(matches(full.data.colors, compact.data.colors, 4)).toBe(true)
    expect(matches(full.motion, compact.motion, 3)).toBe(true)
  })

  it('leaves static scenes and portraits without a usable lip field on the original path', () => {
    const original = decodeSplats(bytes(headFiles.get('orb:jack')![0]), 'splat')
    expect(preparePortrait(original)).toBeNull()
    expect(preparePortrait(original, new Float32Array(original.count * 9), true)).toBeNull()
  })
})
