import { Vector3 } from 'three'
import { expect, it } from 'vitest'
import { fingerSkin } from './scanHandSkin'

const finger = { points: [0, 0.04, 0.06, 0.078].map((y) => new Vector3(0, y, 0)), ids: [1, 2, 3, 4, 5], tag: 2 }
function sample(y: number, z: number) {
  const v = new Vector3(0, y, z)
  const i = y < 0.04 ? 0 : y < 0.06 ? 1 : 2
  const t = (y - finger.points[i].y) / (finger.points[i + 1].y - finger.points[i].y)
  const ids = new Uint16Array(4),
    weights = new Float32Array(4)
  expect(fingerSkin(v, [finger], ids, weights, 0, 2 + (i + t) / 6)).toBe(true)
  expect(weights.reduce((a, b) => a + b)).toBeCloseTo(1, 6)
  const result = new Vector3()
  for (const [k, w] of weights.entries()) {
    if (!w) continue
    expect(ids[k]).toBeGreaterThan(1)
    const point = v.clone()
    if (ids[k] >= 3)
      point
        .sub(finger.points[1])
        .applyAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)
        .add(finger.points[1])
    result.addScaledVector(point, w)
  }
  return { result, ids, weights }
}

// A 40/20 mm finger folded 90 degrees used to turn the inner surface
// back through itself at the middle joint. Check the bisector in 1 mm
// increments, including on the shorter side of the hinge.
it('keeps the inside of a curled knuckle ordered and the distal nail rigid', () => {
  let previous = -Infinity
  for (let k = -5; k <= 5; k++) {
    const { result } = sample(0.04 + 0.001 * k, 0.008)
    const along = result.y + result.z
    expect(along).toBeGreaterThan(previous)
    previous = along
  }
  const { ids, weights } = sample(0.071, -0.008)
  expect(weights[ids.indexOf(4)]).toBe(1)
})
