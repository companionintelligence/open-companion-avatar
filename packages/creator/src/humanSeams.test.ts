import { expect, it } from 'vitest'
import { BufferGeometry, Float32BufferAttribute } from 'three'
import { measureCoverage } from './humanCoverage'
import { blendCharts } from './humanSeams'
import { prepare, type Photo } from './humanMask'

it('matches a projected edge from both photographs without recoloring the chart interiors', () => {
  const side = 128,
    width = side * 2
  const data = new Uint8Array(side * width * 4)
  for (let i = 0; i < data.length; i += 4) {
    const first = (i / 4) % width < side
    data.set([first ? 30 : 128, 72, first ? 40 : 150, 255], i)
  }
  const control = data.slice()
  const result = blendCharts(
    data,
    width,
    side,
    Int32Array.of(0, 1, 2, 3, 4, -1),
    2,
    [0.25, 0.4, 0.75, 0.4, 0.25, 0.6, 0.75, 0.6, 0.15, 0.55],
    false,
    [0, 1, 2]
  )
  expect(result.samples).toBe(4)
  expect(result.before).toBeGreaterThan(30)
  expect(result.after).toBeLessThan(3)
  const middle = (side / 2 + (side / 2) * width) * 4
  expect(Math.abs(data[middle] - data[middle + side * 4])).toBeLessThan(10)
  expect(data.slice(0, 1000)).toEqual(control.slice(0, 1000))
})

it('uses relative silhouette sizes for mixed-resolution turns', () => {
  function view(w: number, h: number): Photo {
    const alpha = new Uint8Array(w * h)
    for (let y = h / 10; y < h * 0.9; y++) alpha.fill(255, y * w + w / 4, y * w + (w * 3) / 4)
    return {
      pixels: {
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4)
      } as ImageData,
      alpha
    }
  }
  const [a, b] = prepare([view(192, 320), view(96, 160), view(96, 160), view(96, 160)])
  expect(a.scale).toBeCloseTo(b.scale * 2)
  expect(a.field).toHaveLength(b.field.length)
  const mesh = new BufferGeometry()
  mesh.setAttribute(
    'position',
    new Float32BufferAttribute([-0.1875, 0, 0, 0.1875, 0, 0, 0.1875, 1, 0, -0.1875, 1, 0], 3)
  )
  mesh.setIndex([0, 1, 2, 0, 2, 3])
  const [front, side] = measureCoverage(mesh, [a, b])
  expect(front).toBeGreaterThan(0.96)
  expect(side).toBe(0)
  mesh.dispose()
})
