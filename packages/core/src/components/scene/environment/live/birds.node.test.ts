import { InstancedMesh, Matrix4, Vector3 } from 'three'
import { expect, it, vi } from 'vitest'
import { Kit } from '../dioramas/kit'
import type { JourneyId } from '../environmentTypes'
import { birdSpecies, birds } from './birds'
import { grade, surveys } from './places'

const worlds = Object.keys(surveys) as JourneyId[]
function flock(id: JourneyId) {
  const kit = new Kit()
  birds(kit, id)
  const root = kit.root.getObjectByName('birds-' + id)!
  const parts = root.children.filter((mesh) => mesh instanceof InstancedMesh)
  const body = parts.find((mesh) => mesh.name === 'Body')!
  return { kit, root, body, parts, step: kit.ticks[0] }
}

const orbit: JourneyId[] = ['star-ferry', 'star-deck']
it('assigns each terrestrial world its own birds', () => {
  expect(new Set(worlds.map(birdSpecies).filter(Boolean)).size).toBe(19)
})

it.each(orbit)('leaves the orbital deck clear in %s', (id) => {
  const kit = new Kit()
  birds(kit, id)
  expect(birdSpecies(id)).toBeUndefined()
  expect(kit.root.children).toHaveLength(0)
  expect(kit.ticks).toHaveLength(0)
  kit.dispose()
})

it.each(worlds.filter((id) => !orbit.includes(id)))(
  'animates the %s flock above the terraces with one shared finish',
  (id) => {
    const { kit, root, body, parts, step } = flock(id)
    expect(root.userData.species).toBe(birdSpecies(id))
    expect(parts).toHaveLength(5)
    expect(new Set(parts.map((mesh) => mesh.material)).size).toBe(1)
    let triangles = 0
    let disposals = 0
    for (const mesh of parts) {
      const { geometry } = mesh
      triangles += (mesh.count * geometry.index!.count) / 3
      for (const key of ['position', 'normal', 'color'])
        expect(geometry.getAttribute(key).array.every(Number.isFinite)).toBe(true)
      mesh.addEventListener('dispose', () => disposals++)
      geometry.addEventListener('dispose', () => disposals++)
    }
    expect(triangles).toBeLessThan(7000)
    const matrix = new Matrix4()
    const points = Array.from({ length: body.count }, () => new Vector3())
    let closest = Infinity
    let clearance = Infinity
    let extent = 0
    let far = 0
    let near = -Infinity
    for (let frame = 0; frame <= 140; frame++) {
      step(frame / 10, 0)
      for (let i = 0; i < body.count; i++) {
        body.getMatrixAt(i, matrix)
        const at = points[i].setFromMatrixPosition(matrix)
        for (let j = 0; j < i; j++) closest = Math.min(closest, at.distanceTo(points[j]))
        clearance = Math.min(clearance, at.y - grade(id, at.x, at.z))
        extent = Math.max(extent, Math.abs(at.x))
        far = Math.min(far, at.z)
        near = Math.max(near, at.z)
      }
    }
    expect(closest).toBeGreaterThan(1.2)
    expect(clearance).toBeGreaterThan(2.5)
    expect(extent).toBeLessThan(3.8)
    expect(far).toBeGreaterThan(-11)
    expect(far).toBeLessThan(-9)
    expect(near).toBeGreaterThan(4)
    for (const mesh of parts) expect(mesh.instanceMatrix.array.every(Number.isFinite)).toBe(true)
    kit.dispose()
    expect(disposals).toBe(10)
    expect(kit.ticks).toHaveLength(0)
  }
)

it('banks the wing tips independently and climbs away from a live beacon', () => {
  const active = flock('tidewatch'),
    quiet = flock('tidewatch')
  const rotation = () => {
    const arm = new Matrix4(),
      hand = new Matrix4()
    active.parts.find((p) => p.name === 'Arm 1')!.getMatrixAt(0, arm)
    active.parts.find((p) => p.name === 'Hand 1')!.getMatrixAt(0, hand)
    return arm.invert().multiply(hand).elements[1]
  }
  const first = rotation()
  let flex = 0
  for (let i = 0; i < 15; i++) {
    active.step(i / 20, 5)
    quiet.step(i / 20, 0)
    flex = Math.max(flex, Math.abs(first - rotation()))
  }
  expect(flex).toBeGreaterThan(0.5)
  expect(active.body.instanceMatrix.array[13] - quiet.body.instanceMatrix.array[13]).toBeGreaterThan(0.5)
  active.kit.dispose()
  quiet.kit.dispose()
})

it('holds a banking pose during reduced motion and resumes without catching up', () => {
  const preference = { matches: true }
  vi.stubGlobal('matchMedia', () => preference)
  try {
    const { kit, step, parts } = flock('kitchen')
    const poses = () => parts.map((p) => p.instanceMatrix.array.slice())
    const initial = poses()
    step(0, 0)
    step(12, 5)
    expect(poses()).toEqual(initial)
    preference.matches = false
    step(12.05, 0)
    expect(poses()).not.toEqual(initial)
    const normal = flock('kitchen')
    normal.step(0, 0)
    normal.step(0.05, 0)
    expect(poses()).toEqual(normal.parts.map((p) => p.instanceMatrix.array))
    normal.kit.dispose()
    kit.dispose()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('restores the same flight and wing positions on any opening story frame', () => {
  const k = new Kit()
  birds(k, 'storm-orchard', 'story')
  function frame(t: number) {
    for (const update of k.ticks) update(t, 0)
    return k.root.children[0].children.map((m) => (m as InstancedMesh).instanceMatrix.array.slice())
  }
  const prior = frame(3.45)
  expect(frame(7)).not.toEqual(prior)
  expect(frame(3.45)).toEqual(prior)
  k.dispose()
})
