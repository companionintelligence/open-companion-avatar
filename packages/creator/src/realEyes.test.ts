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

it('distinguishes the corneal highlight from the softer eye surface and shades the fitted lid margins', () => {
  const recipe = people[4].recipe
  const { points } = humanForm(new Scene(), recipe)
  const [geometry, material] = eyes(points, recipe.iris)
  try {
    expect(material).toHaveProperty('isMeshPhysicalMaterial', true)
    expect(material.clearcoat).toBeGreaterThan(0.35)
    expect(material.clearcoatRoughness).toBeLessThan(material.roughness * 0.68)
    const { position, color } = geometry.attributes
    // Move the central upper lid down. The lash shadow above the eye must
    // darken the same point without transferring to the opposite side.
    const lowered = points.slice()
    lowered[3 * 6785 + 1] -= 0.0014
    const [other, otherMaterial] = eyes(lowered, recipe.iris)
    try {
      const at = (g: typeof geometry) => {
        let best = Infinity
        let value = 0
        for (let i = 0; i < position.count; i++) {
          const p = g.attributes.position
          const distance = Math.hypot(
            p.getX(i) - points[3 * 6785],
            p.getY(i) - points[3 * 6785 + 1] + 0.0028,
          )
          if (distance < best) {
            best = distance
            value = g.attributes.color.getY(i)
          }
        }
        return value
      }
      expect(at(other)).toBeLessThan(at(geometry) - 0.07)
      expect(other.attributes.color.getY(color.count - 1)).toBe(color.getY(color.count - 1))
    } finally {
      other.dispose()
      otherMaterial.map?.dispose()
      otherMaterial.dispose()
    }
  } finally {
    geometry.dispose()
    material.map?.dispose()
    material.dispose()
  }
})
