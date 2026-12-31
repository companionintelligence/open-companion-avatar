import { describe, expect, it } from 'vitest'
import { DataTexture, Scene, Vector3 } from 'three'
import { people } from './portraits'
import { humanForm } from './realBody'
import { eyes } from './realExpressionEyes'

describe('portrait corneas', () => {
  it('keeps the pupil free of painted reflections and varies the iris fibres per eye', () => {
    const recipe = people[0].recipe
    const { points } = humanForm(new Scene(), recipe)
    const [geometry, material] = eyes(points, '#64938d')
    const map = material.map as DataTexture
    const { width, height, data } = map.image
    expect(width).toBe(2 * height)
    if (!data) throw Error('Missing iris texture')
    let different = 0
    let ring = 0
    for (let y = 0; y < height; y++)
      for (let x = 0; x < height; x++) {
        const r = Math.hypot(x + 0.5 - height / 2, y + 0.5 - height / 2) / (0.18 * height)
        const i = 4 * (y * width + x)
        if (r < 0.33) {
          expect(data[i]).toBeLessThan(25)
          expect(data[i + 4 * height]).toBeLessThan(25)
        }
        if (r > 0.5 && r < 0.9) {
          ring++
          if (Math.abs(data[i] - data[i + 4 * height]) > 4) different++
        }
      }
    expect(different / ring).toBeGreaterThan(0.5)
    geometry.dispose()
    map.dispose()
    material.dispose()
  })
  it('changes corneal normals with the gazing eye and leaves the other eye stationary', () => {
    const recipe = people[2].recipe
    const { points } = humanForm(new Scene(), recipe)
    const [g, material] = eyes(points, recipe.iris)
    const n = new Vector3(),
      d = new Vector3()
    expect(g.morphAttributes.normal).toHaveLength(10)
    for (const [k, target] of g.morphAttributes.normal!.entries()) {
      expect(target.name).toBe(g.morphAttributes.position![k].name)
      if (!target.name.startsWith('eyeLook')) continue
      let affected = 0
      let worst = 0
      for (let i = 0; i < target.count; i++) {
        d.fromBufferAttribute(target, i)
        if (!d.lengthSq()) continue
        const left = g.attributes.position.getX(i) > 0
        expect(left).toBe(target.name.endsWith('Left'))
        n.fromBufferAttribute(g.attributes.normal, i).add(d)
        worst = Math.max(worst, Math.abs(n.length() - 1))
        affected++
      }
      expect(affected).toBeGreaterThan(100)
      expect(worst).toBeLessThan(1e-5)
    }
    g.dispose()
    material.map?.dispose()
    material.dispose()
  })
})
