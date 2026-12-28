import { AnimationClip, AnimationMixer, NumberKeyframeTrack, Object3D } from 'three'
import { it, expect } from 'vitest'
import { sampleAction } from '../demo/labScene'

it('keeps the last key when scrubbing to the end, then allows going backwards', () => {
  const object = new Object3D()
  const mixer = new AnimationMixer(object)
  const take = new AnimationClip('Take', 4, [
    new NumberKeyframeTrack('.position[x]', [0, 2, 4], [0, 1, 2]),
  ])
  const action = mixer.clipAction(take).play()
  for (const time of [1, 4, 4, 2, 0, 4]) {
    sampleAction(action, time)
    expect(object.position.x).toBeCloseTo(time / 2)
  }
})
