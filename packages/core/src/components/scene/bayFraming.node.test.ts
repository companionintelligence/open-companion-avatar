import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { canDolly, composeView, type CameraView } from './bayFraming'
import { animalViews } from './avatar/animalView'

describe.each([
  ['phone', 390 / 844, 0],
  ['tablet', 820 / 1180, 0],
  ['desktop', 16 / 9, -0.24]
] as const)('Bay 07 framing on %s', (_device, aspect, shift) => {
  it.each([1, -1])('keeps the eyes and crown in frame, facing %i on z', (facing) => {
    const room: CameraView = { target: [0.2, 1.405, 0], position: [0.2, 1.6, facing * 2.27] }
    const camera = new THREE.PerspectiveCamera(50, aspect, 0.1, 100)
    const project = (x: number, y: number) => new THREE.Vector3(x + 0.2, y, facing * 0.09).project(camera)
    let previous = Infinity
    for (const shot of ['full', 'mid', 'upper', 'head'] as const) {
      const { target, position } = composeView(room, shot, shift)
      camera.position.set(...position)
      camera.lookAt(...target)
      camera.updateMatrixWorld()
      expect(position[2] * facing).toBeLessThan(previous)
      expect(position[2] * facing).toBeGreaterThan(0.5)
      previous = position[2] * facing
      expect(project(0, 1.82).y).toBeLessThan(0.94)
      expect(project(0, 1.67).y).toBeGreaterThan(0.2)
      expect(project(0, 1.67).y).toBeLessThan(0.7)
      expect(Math.abs(project(-0.105, 1.67).x)).toBeLessThan(0.92)
      expect(Math.abs(project(0.105, 1.67).x)).toBeLessThan(0.92)
      if (shot === 'full') expect(project(0, 0).y).toBeGreaterThan(-0.96)
    }
    expect(composeView(room, 'room', shift)).toEqual({
      target: [0.2 + shift, 1.405, 0],
      position: [0.2, 1.6, facing * 2.27]
    })
  })
})

it('measures forward clearance relative to a rotated presenter, even off the origin', () => {
  const room: CameraView = { target: [-1, 1.4, 1], position: [-3.27, 1.6, 1] }
  expect(canDolly([-1.65, 1.6, 1], room)).toBe(true)
  expect(canDolly([-0.1, 1.6, 1], room)).toBe(false)
  expect(canDolly([-1, 1.6, 2.27], room)).toBe(false)
  expect(composeView(room, 'head', 0).position[0]).toBeLessThan(-1.5)
})

it('keeps the museum close-up clear of the hairstyle controls at phone and tablet sizes', () => {
  const origin: CameraView = { target: [0, 1.405, 0], position: [0, 1.6, 2.27] }
  for (const [w, h] of [[390, 844], [1024, 768]]) {
    const view = composeView(origin, 'head', w < h ? 0 : 0.15, true)
    const camera = new THREE.PerspectiveCamera(50, w / h, 0.01, 100)
    camera.position.set(...view.position)
    camera.lookAt(...view.target)
    camera.updateMatrixWorld()
    const crown = new THREE.Vector3(-0.10, 1.82, 0.03).project(camera)
    if (w < h) expect(h * (1 - crown.y) / 2).toBeGreaterThan(165)
    else expect(w * (1 + crown.x) / 2).toBeGreaterThan(478)
  }
  expect(composeView(origin, 'room', 0.15, true)).toEqual(composeView(origin, 'room', 0.15))
})

it('frames the cat at paw height and keeps the eyes and ears in the Studio crop', () => {
  const room: CameraView = { target: [0, 0.36, 0.09], position: [0.69, 0.64, 1.72] }
  for (const shot of ['full', 'upper', 'head'] as const) {
    const view = composeView(room, shot, -0.11, false, 'maine-coon')
    const camera = new THREE.PerspectiveCamera(50, 1.1, 0.01, 100)
    camera.position.fromArray(view.position)
    camera.lookAt(...view.target)
    camera.updateMatrixWorld()
    const project = (height: number) => new THREE.Vector3(0, height, 0.22).project(camera)
    expect(Math.abs(project(0.48).y)).toBeLessThan(0.43)
    expect(project(0.59).y).toBeLessThan(0.84)
    if (shot === 'full') expect(project(0).y).toBeGreaterThan(-0.77)
  }
})

it.each(['labrador-retriever', 'alpaca'] as const)('keeps the %s muzzle and ears in the Studio view', (animal) => {
  const profile = animalViews[animal]
  for (const shot of ['full', 'upper', 'head'] as const) {
    const room = { position: profile.camera, target: profile.target }
    const view = composeView(room, shot, 0.025, false, animal)
    const lens = new THREE.PerspectiveCamera(50, 1.1, 0.01, 100)
    lens.position.fromArray(view.position)
    lens.lookAt(...view.target)
    lens.updateMatrixWorld()
    const muzzle = new THREE.Vector3(...profile.face)
    const crown = muzzle.clone().setY(profile.touch[1])
    for (const part of [muzzle, crown]) {
      const point = part.project(lens)
      expect(Math.abs(point.x)).toBeLessThan(0.84)
      expect(Math.abs(point.y)).toBeLessThan(0.88)
    }
    if (shot === 'full') expect(new THREE.Vector3(0, 0, 0.33).project(lens).y).toBeGreaterThan(-0.9)
  }
})
