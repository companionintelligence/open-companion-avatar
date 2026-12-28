import { AnimationClip, AnimationMixer, BoxGeometry, Mesh, Scene } from 'three'
import { expect, it } from 'vitest'
import { createFaceTake, faceAt, animateFace, lookWeights } from './faceTake'

it('keeps the blink peak, bridges a short loss and rejects an ambiguous or long absence', () => {
  const a = { jawOpen: 0.1, eyeBlinkLeft: 0 }
  const b = { jawOpen: 0.8, eyeBlinkLeft: 0.95 }
  const take = createFaceTake([a, a, b, a, null, a, b, b, a, a])
  expect(faceAt(take, 0.1).eyeBlinkLeft).toBeCloseTo(0.95)
  expect(faceAt(take, 0.2).jawOpen).toBeLessThan(0.2)
  expect(() => createFaceTake([a, a, null, null, null, null, null, null, null, null, a])).toThrow()
})
it('plays named channels in the mesh order alongside a body take and holds the last face', () => {
  const root = new Scene()
  const head = new Mesh(new BoxGeometry())
  head.name = 'HeadSurface'
  head.morphTargetDictionary = { jawOpen: 1, eyeBlinkLeft: 0 }
  head.morphTargetInfluences = [0, 0]
  const eye = new Mesh(new BoxGeometry())
  eye.name = 'Eye'
  eye.morphTargetDictionary = { eyeLookOutLeft: 0 }
  eye.morphTargetInfluences = [0]
  root.add(head, eye)
  const take = createFaceTake([
    { jawOpen: 0 },
    { jawOpen: 1, eyeLookOutLeft: 0.8 },
    { jawOpen: 1, eyeLookOutLeft: 0.8 }
  ])
  const c = animateFace(root, take, new AnimationClip('Dance', 2, []))
  const mixer = new AnimationMixer(root)
  mixer.clipAction(c).play()
  mixer.setTime(0.1)
  expect(head.morphTargetInfluences).toEqual([0, 1])
  mixer.setTime(1)
  expect(head.morphTargetInfluences).toEqual([0, 1])
  expect(eye.morphTargetInfluences![0]).toBeCloseTo(0.8)
  expect(c.duration).toBe(2)
  expect(lookWeights(-0.75)).toMatchObject({ eyeLookInLeft: 0.75, eyeLookOutRight: 0.75 })
})
