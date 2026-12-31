import { Bone, BufferAttribute, Color, Skeleton, SkinnedMesh, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { strandFlex } from './strandFlex'
import { strandGroom } from './strands'

// Two identical strands sharing a completely stationary guide isolate local
// simulation from the large motion of the skinned locks. The first two rings
// are rigidly attached to the head. All later rings have equal skin weights.
function pair() {
  const head = new Bone()
  const guide = new Bone()
  guide.name = 'HairGuide0_1'
  head.add(guide)
  const groom = strandGroom(new Color(0x231909), new Vector3())
  for (const x of [-0.001, 0.001]) {
    groom.fibre(Array.from({ length: 9 }, (_, i) => new Vector3(x, 1.7 - i * 0.01, 0)))
  }
  const { geometry, material } = groom.finish()
  const { position } = geometry.attributes
  if (!(position instanceof BufferAttribute)) throw Error('Expected a packed hair buffer')
  const ids = new BufferAttribute(new Uint8Array(4 * position.count), 4)
  const weights = new BufferAttribute(new Uint8Array(4 * position.count), 4, true)
  for (let i = 0; i < position.count; i++) {
    const free = i % 27 >= 6 ? 1 : 0
    ids.setZ(i, free)
    weights.setXYZW(i, 1 - free, 0, free, 0)
  }
  geometry.setAttribute('skinWeight', weights)
  geometry.setAttribute('skinIndex', ids)
  const mesh = new SkinnedMesh(geometry, material)
  mesh.userData.fibres = 2
  mesh.bind(new Skeleton([head, guide]))
  const bind = position.array.slice()
  const mid = (ring: number) => {
    const center = new Vector3()
    for (let i = 0; i < 3; i++)
      center.add(new Vector3().fromBufferAttribute(position, 3 * ring + i))
    return center.divideScalar(3)
  }
  const rest = Array.from({ length: 18 }, (_, i) => mid(i))
  const delta = (i: number) => mid(i).sub(rest[i])
  const step = strandFlex(mesh)!
  step(0, 0, 0, true)
  return { step, head, mesh, position, bind, mid, rest, delta }
}

it('bends at multiple points in 3D, preserves segment lengths and repeats after a reset', () => {
  const { step, delta, mid, rest, position, bind } = pair()
  const gust = () => {
    for (let i = 1; i <= 16; i++) step(1 / 60, i / 60, 15, false)
  }
  gust()
  const moved = position.array.slice()
  expect(delta(8).distanceTo(delta(17))).toBeGreaterThan(0.0001)
  expect(delta(4).clone().cross(delta(8)).length()).toBeGreaterThan(1e-9)
  let error = 0
  for (let i = 1; i <= 60; i++) {
    step(1 / 30, 1 + i / 30, i % 8 < 4 ? 20 : -20, false)
    for (let j = 0; j < rest.length; j++) {
      if (j % 9 < 2) expect(mid(j)).toEqual(rest[j])
      else {
        const length = rest[j].distanceTo(rest[j - 1])
        error = Math.max(error, Math.abs(length - mid(j).distanceTo(mid(j - 1))))
      }
    }
  }
  expect(error).toBeLessThan(0.0000003)
  step(0, 0, 0, true)
  expect(position.array).toEqual(bind)
  gust()
  expect(position.array).toEqual(moved)
})

it('reacts to head acceleration with stationary guides and settles without wind', () => {
  const { step, delta, head } = pair()
  head.position.x = 0.015
  head.updateMatrixWorld()
  step(1 / 60, 1 / 60, 0, false)
  expect(delta(8).x).toBeLessThan(-0.0001)
  expect(delta(0).length()).toBe(0)
  for (let i = 2; i <= 180; i++) step(1 / 60, i / 60, 0, false)
  expect(delta(8).length()).toBeLessThan(0.000001)
})

it('keeps idle buffers untouched, settles to exact bind and survives tiny or skipped ticks', () => {
  const { step, position, bind } = pair()
  const version = position.version
  step(1 / 60, 1 / 60, 0, false)
  expect(position.version).toBe(version)
  step(0.1, 0.12, 18, false)
  expect(position.array).not.toEqual(bind)
  const snapshot = position.array.slice()
  step(Number.MIN_VALUE, 0.12, 18, false)
  expect(position.array).toEqual(snapshot)
  for (let i = 1; i <= 360; i++) step(1 / 120, 0.12 + i / 120, 0, false)
  expect(position.array).toEqual(bind)
  const settled = position.version
  step(1 / 60, 3.14, 0, false)
  expect(position.version).toBe(settled)
  step(0.1, 3.24, 20, false)
  step(1, 4.24, 20, false)
  expect(position.array).toEqual(bind)
})

it('keeps wind direction and amplitude consistent across 30, 60 and 120 Hz', () => {
  function displacement(hz: number, wind: number) {
    const { step, delta } = pair()
    for (let i = 1; i <= hz / 2; i++) step(1 / hz, i / hz, wind, false)
    return delta(8)
  }
  const reference = displacement(60, 10)
  expect(reference.z).toBeLessThan(-0.0005)
  expect(displacement(60, -10).z).toBeGreaterThan(0.0005)
  expect(reference.distanceTo(displacement(30, 10))).toBeLessThan(1e-6)
  expect(reference.distanceTo(displacement(120, 10))).toBeLessThan(0.00015)
})
