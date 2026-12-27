import { Box3, Mesh, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { exchangeHandle, exchangeInside, exchangeTop, makeExchangeKit } from './exchangeKit'
import { workMotion } from './exchangeMotion'
import { exchangeStories } from './exchangeStories'

const stories = Object.values(exchangeStories)

it.each(stories)('keeps the $object clear of the moving door and grounded at each rest', (story) => {
  const kit = makeExchangeKit(story)
  const { root, object, door, handle } = kit
  try {
    expect(handle.parent).toBe(door)
    expect(object.position.toArray()).toEqual(exchangeInside)
    const bounds = new Box3().setFromObject(root, true)
    expect(bounds.min.y).toBeCloseTo(0, 5)
    expect(bounds.max.y).toBeCloseTo(1.18, 5)
    expect(Math.max(-bounds.min.x, bounds.max.x)).toBeLessThan(0.271)
    expect(bounds.max.z).toBeLessThan(0.24)
    expect(bounds.min.z).toBeGreaterThan(-0.181)
    let draws = 0,
      triangles = 0
    root.traverse((node) => {
      if (!(node instanceof Mesh)) return
      draws++
      triangles += (node.geometry.index?.count ?? node.geometry.attributes.position.count) / 3
    })
    expect(draws).toBeLessThanOrEqual(5)
    expect(triangles).toBeLessThan(10000)
    // Check the actual actor timeline and the transformed mesh vertices.
    const box = new Box3(),
      swing = new Box3()
    const p = new Vector3()
    for (let frame = 0; frame <= 160; frame++) {
      const t = frame / 10
      const { item, roll, opening, focus } = workMotion(story, t)
      kit.setOpen(opening)
      kit.setFocus(focus)
      object.position.set(...item)
      object.rotation.z = roll
      root.updateMatrixWorld(true)
      expect(handle.getWorldPosition(p).distanceTo(new Vector3(...exchangeHandle(opening)))).toBeLessThan(1e-6)
      box.setFromObject(object, true)
      swing.setFromObject(door, true)
      expect(swing.max.z).toBeLessThan(0.54)
      expect(swing.intersectsBox(box)).toBe(false)
      if (box.min.z < 0.18 && box.min.y < 1.1799) {
        expect(box.min.x).toBeGreaterThan(-0.158)
        expect(box.max.x).toBeLessThan(0.158)
        expect(box.min.y).toBeGreaterThan(0.9899)
        expect(box.max.y).toBeLessThan(1.162)
      }
      if (!frame) expect(box.min.y).toBeCloseTo(0.99, 5)
    }
    expect(object.position.toArray()).toEqual(exchangeTop)
    expect(box.min.y).toBeCloseTo(1.18, 5)
  } finally {
    kit.dispose()
  }
})

it('keeps the grip in the rotated and scaled cabinet frame and holds the door at each stop', () => {
  const kit = makeExchangeKit(stories[0])
  try {
    kit.root.rotation.y = 0.8
    kit.root.scale.setScalar(0.61)
    kit.root.position.set(4.8, 1.3, -5.2)
    for (const t of [-1, 0, 0.3, 0.5, 1, 2]) {
      const value = Math.min(1, Math.max(0, t))
      kit.setOpen(t)
      const grip = kit.handle.getWorldPosition(new Vector3())
      expect(grip.distanceTo(kit.root.localToWorld(new Vector3(...exchangeHandle(value))))).toBeLessThan(1e-6)
    }
    expect(exchangeHandle(0)[0]).toBeCloseTo(0.103)
    expect(exchangeHandle(1)[0]).toBeCloseTo(-0.172)
  } finally {
    kit.dispose()
  }
})

it.each([
  ['concert-stage', 4],
  ['aurora-post', 4],
  ['tidewatch', 3],
  ['star-ferry', 3]
] as const)('plays the %s inspection rhythm twice without leaving the light stuck on', (id, expected) => {
  const kit = makeExchangeKit(exchangeStories[id])
  try {
    const light = kit.object.getObjectByName('exchange-light')!
    expect(light.visible).toBe(false)
    for (let run = 0; run < 2; run++) {
      let pulses = 0
      for (let t = 0; t <= 100; t++) {
        const previous = light.visible
        kit.setFocus(t / 100)
        if (light.visible && !previous) pulses++
      }
      expect(pulses).toBe(expected)
      expect(light.visible).toBe(false)
    }
  } finally {
    kit.dispose()
  }
})
