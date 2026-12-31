import { expect, it } from 'vitest'
import { portraitSurface, refineSkin } from './realSkin'

const width = 524
const size = width * 436
const rgba = (r: number, g: number, b: number) => {
  const pixels = new Uint8ClampedArray(4 * size)
  for (let i = 0; i < size; i++) pixels.set([r, g, b, 255], 4 * i)
  return pixels
}

it('grades fixed fine folds continuously with age in both maps, respecting measured skin', () => {
  const captured = portraitSurface(rgba(145, 128, 116))
  function bake(normal: boolean, age: number, fitted = false) {
    const data = normal ? rgba(128, 128, 255) : rgba(158, 115, 102)
    const canvas = {
      getImageData: () => ({ data }),
      putImageData: () => {},
    } as unknown as CanvasRenderingContext2D
    refineSkin(canvas, normal, fitted ? captured : undefined, age)
    return data
  }
  for (const normal of [false, true]) {
    const young = bake(normal, 0)
    const middle = bake(normal, 50)
    const old = bake(normal, 100)
    const fittedYoung = bake(normal, 0, true)
    const fittedOld = bake(normal, 100, true)
    let changed = 0
    let partial = 0
    let measured = 0
    for (let i = 0; i < size; i++) {
      const offset = 4 * i
      const x = i % width
      const y = Math.floor(i / width)
      if (x < 4 || y < 4 || x >= width - 4 || y >= 432) {
        if (old[offset] !== young[offset]) throw Error('Changed atlas edge')
      }
      if (normal) {
        const length = Math.hypot(old[offset] - 128, old[offset + 1] - 128, old[offset + 2] - 128)
        if (Math.abs(length - 127) > 1) throw Error('Invalid aged normal')
      }
      const diff = Math.abs(young[offset] - old[offset])
      changed += diff
      partial += Math.abs(young[offset] - middle[offset])
      measured += Math.abs(fittedYoung[offset] - fittedOld[offset])
    }
    expect(changed).toBeGreaterThan(20000)
    expect(partial / changed).toBeGreaterThan(0.2)
    expect(partial / changed).toBeLessThan(0.8)
    expect(measured).toBeLessThan(changed * 0.45)
  }
})
