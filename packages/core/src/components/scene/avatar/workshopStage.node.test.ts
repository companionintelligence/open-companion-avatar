import { createAvatar, starter, disposeAvatar, creatures, hasWings } from '@ci-avatar/creator'
import { PerspectiveCamera, Vector3, Mesh, SkinnedMesh } from 'three'
import { expect, it } from 'vitest'
import { frameWorkshop, workshopStage } from './workshopStage'
const idle = { enabled: true, reduced: false, voice: true, speaking: false, audio: null }
it.each(creatures)('makes %s respond to speech and taps and respect motion settings', (family) => {
  const scene = createAvatar({ ...starter(family), headSize: 100, height: 100, earSize: 100 })
  const actor = workshopStage(scene)
  const cameras = [0.45, 16 / 9].map((aspect) => {
    const camera = new PerspectiveCamera(50, aspect)
    const view = frameWorkshop(scene, camera, 0.5, 0)
    camera.position.set(...view.cameraPosition)
    camera.lookAt(...view.cameraTarget)
    camera.updateMatrixWorld(true)
    return camera
  })
  const joint = scene.getObjectByName(hasWings(family) ? 'LeftWing' : 'RightFrontPaw')!
  const mouth = scene.getObjectByName('Expression') as Mesh
  const open = () => mouth.morphTargetInfluences![mouth.morphTargetDictionary!.jawOpen]
  actor.tick(0.02, { ...idle, speaking: true })
  expect(open()).toBeGreaterThan(0.1)
  actor.tick(0.02, {
    ...idle,
    speaking: true,
    audio: { energy: 0, isSpeaking: false, lowBand: 0, midBand: 0, highBand: 0 }
  })
  expect(open()).toBe(0)
  actor.tick(0.02, { ...idle, audio: { energy: 0.3, isSpeaking: true, lowBand: 0.1, midBand: 0.2, highBand: 0.3 } })
  expect(open()).toBeGreaterThan(0.8)
  const start = joint.getWorldPosition(new Vector3())
  actor.tap()
  let peak = 0,
    extent = 0
  const p = new Vector3()
  for (let i = 0; i < 33; i++) {
    actor.tick(0.1, idle)
    peak = Math.max(peak, start.distanceTo(joint.getWorldPosition(p)))
    for (const camera of cameras) {
      if (i % 2 === 0)
        scene.traverse((node) => {
          if (!(node instanceof SkinnedMesh)) return
          for (let index = 0; index < node.geometry.attributes.position.count; index += 5) {
            node.getVertexPosition(index, p).applyMatrix4(node.matrixWorld).project(camera)
            extent = Math.max(extent, Math.abs(p.x), Math.abs(p.y))
          }
        })
      for (const name of ['Head', 'LeftEar', 'RightEar', 'LeftFrontToes', 'RightFrontToes']) {
        scene.getObjectByName(name)!.getWorldPosition(p).project(camera)
        expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(0.95)
      }
    }
  }
  expect(peak).toBeGreaterThan(0.15)
  expect(extent).toBeLessThan(1)
  for (const off of [
    { ...idle, enabled: false },
    { ...idle, reduced: true }
  ]) {
    actor.tap()
    for (let i = 0; i < 15; i++) actor.tick(0.1, off)
    expect(joint.getWorldPosition(p).distanceTo(start)).toBeLessThan(0.03)
  }
  disposeAvatar(scene)
})

it('keeps a seated Workshop avatar at head height and responsive to listening, speech and waving', () => {
  const scene = createAvatar({ ...starter('person'), seated: true, hair: 'braids' })
  const actor = workshopStage(scene)
  const head = scene.getObjectByName('Head')!
  const view = frameWorkshop(scene, new PerspectiveCamera(50, 1), 0.5, 0)
  expect(scene.getObjectByName('ChairFrame')).toBeDefined()
  expect(view.headWorldPosition.y).toBeLessThan(1.25)
  expect(view.cameraTarget[1]).toBeCloseTo(head.getWorldPosition(new Vector3()).y + 0.12, 4)
  const hand = scene.getObjectByName('RightHand')!
  const before = hand.getWorldPosition(new Vector3())
  for (let i = 0; i < 12; i++) actor.tick(0.1, { ...idle, listening: true })
  expect(head.rotation.z).toBeGreaterThan(0.08)
  actor.tap()
  for (let i = 0; i < 12; i++) actor.tick(0.1, { ...idle, speaking: true })
  expect(hand.getWorldPosition(new Vector3()).distanceTo(before)).toBeGreaterThan(0.15)
  const lips = scene.getObjectByName('Expression') as Mesh
  expect(lips.morphTargetInfluences![lips.morphTargetDictionary!.jawOpen]).toBeGreaterThan(0.1)
  actor.tick(0.1, { ...idle, reduced: true, voice: false })
  expect(head.getWorldPosition(new Vector3()).distanceTo(view.headWorldPosition)).toBeLessThan(0.01)
  disposeAvatar(scene)
})
