import { describe, it, expect } from 'vitest'
import { TorusGeometry, SphereGeometry } from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Camera } from './scanSurface'
import { fitContours } from './scanContour'

const views = (radius: number) =>
  Array.from({ length: 16 }, (_, j) => {
    const angle = (Math.PI * j) / 8
    const width = 260,
      scale = 800,
      distance = 4,
      cx = 130
    const projected = (scale * radius) / Math.sqrt(1 - (radius / distance) ** 2)
    const mask = Uint8Array.from({ length: width ** 2 }, (_, i) =>
      Number(Math.hypot((i % width) + 0.5 - cx, Math.floor(i / width) + 0.5 - cx) < projected)
    )
    return {
      cx,
      cy: cx,
      width,
      height: width,
      scale,
      distance,
      cos: Math.cos(angle),
      sin: Math.sin(angle),
      mask
    } as Camera
  })
const shape = (g: SphereGeometry | TorusGeometry) => {
  const geom = mergeVertices(g.deleteAttribute('normal').deleteAttribute('uv').translate(0, 0.89, 0))
  return {
    positions: new Float32Array(geom.attributes.position.array),
    indices: new Uint32Array(geom.index!.array)
  }
}
describe('multi-view silhouette refinement', () => {
  it('moves the observed perimeter both inward and outward while rejecting a wrong mask', () => {
    for (const r of [0.095, 0.105]) {
      const mesh = shape(new SphereGeometry(0.1, 56, 34))
      const c = views(r)
      c[2].mask.fill(0)
      c[4].mask.fill(1)
      const idx = mesh.indices.slice()
      fitContours(mesh, c)
      const errors = []
      for (let i = 0; i < mesh.positions.length; i += 3) {
        const [x, y, z] = mesh.positions.subarray(i, i + 3)
        errors.push(Math.abs(Math.hypot(x, y - 0.89, z) - r))
      }
      expect(errors.reduce((a, b) => a + b, 0) / errors.length).toBeLessThan(0.0033)
      expect(Math.max(...errors)).toBeLessThan(0.006)
      expect(mesh.indices).toEqual(idx)
    }
  })
  it('does not invent observations on an occluded ring', () => {
    const mesh = shape(new TorusGeometry(0.07, 0.017))
    const initial = mesh.positions.slice()
    fitContours(mesh, views(0.133))
    expect(mesh.positions).toEqual(initial)
  })
})
