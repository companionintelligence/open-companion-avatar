import { PerspectiveCamera, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { GuideLens } from './guideLens'

function room() {
  const camera = new PerspectiveCamera(50, 390 / 844)
  const lens = new GuideLens()
  const head = new Vector3(0, 1.6, 0)
  camera.position.set(0, 1.6, 3.3)
  const screenY = () => (1 - head.clone().project(camera).y) / 2
  const frame = (aim?: number, still = false, taken = false) => {
    camera.updateMatrixWorld()
    lens.frame(camera, head, aim, 1 / 60, still, taken)
    return screenY()
  }
  return { camera, head, lens, frame }
}

it('frames a moving guide above the transcript without accumulating an offset or moving the orbit', () => {
  const { camera, head, frame } = room()
  const original = camera.projectionMatrix.clone()
  expect(frame()).toBeCloseTo(.5)
  expect(frame(.35)).toBeGreaterThan(.35)
  for (let i = 0; i < 90; i++) frame(.35)
  expect(frame(.35)).toBeCloseTo(.35, 3)
  // A room action turns to the window and moves the actor sideways.
  camera.lookAt(0, 1.9, 0)
  head.set(.48, 1.54, .25)
  const angle = camera.quaternion.clone()
  for (let i = 0; i < 90; i++) frame(.35)
  expect(frame(.35)).toBeCloseTo(.35, 3)
  expect(camera.quaternion.toArray()).toEqual(angle.toArray())
  expect(camera.position.toArray()).toEqual([0, 1.6, 3.3])
  for (let i = 0; i < 90; i++) frame()
  expect(camera.projectionMatrix).toEqual(original)
})

it('cuts for reduced motion, keeps a hand-adjusted view and restores the lens on exit', () => {
  const { camera, lens, frame } = room()
  expect(frame(.35, true, true)).toBeCloseTo(.5)
  expect(frame(.35, true)).toBeCloseTo(.35)
  camera.lookAt(0, 1.3, 0)
  expect(frame(.35, false, true)).toBeLessThan(.3)
  lens.clear()
  expect(camera.view?.enabled).toBe(false)
  expect(frame(.35, true)).toBeCloseTo(.35)
  expect(frame(undefined, true)).toBeCloseTo(.4, 1)
})

it('leaves an existing off-axis view alone', () => {
  const { camera, lens, frame } = room()
  camera.setViewOffset(390, 844, 2, 5, 390, 844)
  const projection = camera.projectionMatrix.clone()
  frame(.35)
  lens.clear()
  expect(camera.projectionMatrix).toEqual(projection)
})

it('does not overwrite a new off-axis owner on the same camera, even when leaving the scene', () => {
  const { camera, lens, frame } = room()
  expect(frame(.35, true)).toBeCloseTo(.35)
  camera.setViewOffset(390, 844, 9, 20, 390, 844)
  const projection = camera.projectionMatrix.clone()
  frame(.32, true)
  lens.clear()
  expect(camera.projectionMatrix).toEqual(projection)
  camera.clearViewOffset()
  expect(frame(.36, true)).toBeCloseTo(.36)
  lens.clear()
  expect(frame()).toBeCloseTo(.5)
})

it('fits a tall animal above the phone chat without moving the orbit, then restores its size', () => {
  const { camera, head, lens } = room()
  const original = camera.projectionMatrix.clone()
  camera.updateMatrixWorld()
  for (let i = 0; i < 100; i++) lens.frame(camera, head, 0.25, 1 / 60, false, false, 1.62)
  expect(camera.view?.height).toBeCloseTo(1.62, 3)
  expect(head.clone().project(camera).y).toBeCloseTo(0.5, 3)
  expect(head.clone().project(camera).x).toBeCloseTo(0, 4)
  expect(camera.position.toArray()).toEqual([0, 1.6, 3.3])
  lens.frame(camera, head, 0.4, 1 / 60, true, true, 1)
  expect(camera.view?.height).toBeCloseTo(1.62, 3)
  lens.frame(camera, head, undefined, 1 / 60, true, false)
  expect(camera.projectionMatrix).toEqual(original)
})
