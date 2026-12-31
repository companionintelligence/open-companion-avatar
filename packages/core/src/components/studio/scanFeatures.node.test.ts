import { expect, it } from 'vitest'
import { facialFeatures } from './scanFeatures'
import { subdivideHead } from './scanFace'

it('follows tilted lids and the lip line, leaving closed eyes and surrounding skin alone', () => {
  const points = Array.from({ length: 468 }, () => ({ x: 0, y: 0, z: 0 }))
  const shape = (indices: number[], cx: number, cy: number, w: number, h: number) => {
    for (const [j, i] of indices.entries()) {
      const t = (2 * Math.PI * j) / indices.length
      const x = w * Math.cos(t),
        y = h * Math.sin(t)
      points[i] = { x: cx + x, y: cy + y + 0.3 * x, z: 0 }
    }
  }
  shape([33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], -32, -31, 14, 5)
  shape([61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146], 0, 30, 24, 8)
  for (const [k, i] of [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308].entries())
    points[i] = { x: k * 4 - 20, y: 30 + 0.3 * (k * 4 - 20), z: 0 }
  const shapeAt = facialFeatures(points, 0.001)
  expect(shapeAt(-32, -31)).toBeGreaterThan(0.0008)
  expect(shapeAt(0, 34)).toBeGreaterThan(shapeAt(0, 30))
  expect(shapeAt(32, -31)).toBe(0)
  expect(shapeAt(-32, -50)).toBe(0)
  expect(shapeAt(100, 22)).toBe(0)
})

it('follows a curved closed smile and a raised lid outside a tracked eye', () => {
  const points = Array.from({ length: 478 }, () => ({ x: 0, y: 0, z: 0 }))
  const shape = (ids: number[], x: number, y: number, w: number, h: number) => {
    ids.forEach((id, i) => {
      const t = (2 * Math.PI * i) / ids.length
      points[id] = { x: x + w * Math.cos(t), y: y + h * Math.sin(t), z: 0 }
    })
  }
  shape([33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], -32, -30, 14, 5)
  shape([61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146], 0, 30, 29, 10)
  const line = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308]
  line.forEach((id, i) => {
    const x = (i - 5) * 4
    const y = 30 - (x * x) / 64
    points[id] = { x, y, z: 0 }
    points[[78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308][i]] = { x, y: y + 0.2, z: 0 }
  })
  const relief = facialFeatures(points, 0.001)
  expect(relief(16, 26)).toBeLessThan(relief(16, 30) - 0.001)
  expect(relief(-32, -36)).toBeGreaterThan(0.00025)
  expect(relief(-32, -45)).toBe(0)
})
it('refines a measured detail patch without splitting unrelated edges or opening its boundary', () => {
  const mesh = {
    positions: new Float32Array([-1, 1.6, 0, 1, 1.6, 0, 0, 1.62, 0.1, 0, 1.58, 0.1]),
    indices: new Uint32Array([0, 1, 2, 1, 0, 3, 2, 1, 3, 0, 2, 3])
  }
  subdivideHead(mesh, (_, __, z) => z > 0.09)
  expect(mesh.positions.length).toBe(15)
  expect(mesh.indices.length).toBe(18)
  const edges = new Map<string, number>()
  for (let j = 0; j < mesh.indices.length; j++) {
    const a = mesh.indices[j],
      b = mesh.indices[j % 3 === 2 ? j - 2 : j + 1]
    const key = Math.min(a, b) + ',' + Math.max(a, b)
    edges.set(key, (edges.get(key) ?? 0) + 1)
  }
  expect([...edges.values()].every((n) => n === 2)).toBe(true)
})
