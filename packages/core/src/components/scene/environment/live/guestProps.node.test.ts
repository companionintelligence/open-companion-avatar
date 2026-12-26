import * as T from 'three'
import { it, expect } from 'vitest'
import { Kit, type V } from '../dioramas/kit'
import { guestProp } from './guestProps'
import { surveys } from './places'
import type { EnvironmentPreset } from '../environmentTypes'

const ids = Object.keys(surveys) as EnvironmentPreset[]
const at: V = [-3.9, 1.83, 4.2]
const hand = new T.Vector3(...at).add(new T.Vector3(0, 1.03, 0.36))

it.each(ids)('keeps %s guest equipment inside its walk footprint throughout use', (id) => {
  const k = new Kit()
  try {
    const tick = guestProp(k, id, at)
    k.finish()
    const root = k.root.getObjectByName('guest-prop-' + id)!
    const bounds = new T.Box3()
    const pt = new T.Vector3()
    let draws = 0,
      nearest = Infinity
    function sample() {
      const state: string[] = []
      root.updateMatrixWorld(true)
      root.traverseVisible((n) => {
        if (!(n instanceof T.Mesh)) return
        draws++
        state.push(n.matrixWorld.elements.join())
        const positions = n.geometry.attributes.position
        for (let j = 0; j < positions.count; j++) {
          pt.fromBufferAttribute(positions, j).applyMatrix4(n.matrixWorld)
          nearest = Math.min(nearest, pt.distanceTo(hand))
          bounds.expandByPoint(pt)
        }
      })
      return state
    }
    const idle = sample()
    for (const t of [0, 0.17, 0.32, 0.5, 0.7, 0.83, 1.2, 3.4]) {
      tick(24 + t, true)
      draws = 0
      const state = sample()
      if (t === 0.7) expect(state).not.toEqual(idle)
      expect(draws).toBeLessThanOrEqual(14)
    }
    tick(28, false)
    expect(sample()).toEqual(idle)
    bounds.translate(root.position.clone().negate())
    expect(bounds.min.x).toBeGreaterThanOrEqual(-0.825)
    expect(bounds.max.x).toBeLessThanOrEqual(0.825)
    expect(bounds.min.y).toBeCloseTo(0, 2)
    expect(bounds.max.y).toBeLessThanOrEqual(1.44)
    expect(bounds.min.z).toBeGreaterThanOrEqual(-0.44)
    expect(bounds.max.z).toBeLessThanOrEqual(0.44)
    expect(nearest).toBeLessThan(0.116)
  } finally {
    k.dispose()
  }
})
