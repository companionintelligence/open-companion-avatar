import { AnimationMixer, Mesh, Quaternion, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { animationClips, createAvatar, disposeAvatar, people } from './index'
import { faceTake } from './faceTake'
import { composePerformance, importedMotion } from './performanceMix'

it('layers a shorter face take and speech over motion without losing hand, hip or eye tracks', () => {
  const model = createAvatar(people[0].recipe)
  const mixer = new AnimationMixer(model)
  try {
    const body = animationClips(model)[1]
    const face = faceTake(
      model,
      Array(24).fill({ yaw: 0.28, jawOpen: 0.9, eyeBlinkRight: 1, browInnerUp: 0.77 }),
      24,
    )
    const voice = {
      times: Float32Array.of(0, 0.5, 1.2),
      duration: 1.2,
      frames: [{ viseme_aa: 0 }, { viseme_aa: 1 }, { viseme_aa: 0 }],
    }
    const clip = composePerformance(model, body, face, voice)
    const tracks = clip.tracks.map((t) => t.name)
    expect(clip.duration).toBe(body.duration)
    expect(clip.validate()).toBe(true)
    expect(new Set(tracks).size).toBe(tracks.length)
    const weight = (name: string, key: string) => {
      const mesh = model.getObjectByName(name) as Mesh
      return mesh.morphTargetInfluences![mesh.morphTargetDictionary![key]]
    }
    const at = (name: string) => clip.tracks.find((t) => t.name === name)!
    for (const joint of ['Hips.position', 'RightHand.quaternion', 'LeftHandIndex2.quaternion'])
      expect(at(joint).values).toEqual(body.tracks.find((t) => t.name === joint)!.values)
    mixer.clipAction(clip).play()
    mixer.setTime(0.5)
    expect(weight('Lashes', 'eyeBlinkRight')).toBeCloseTo(1)
    expect(weight('Brows', 'browInnerUp')).toBeCloseTo(0.77)
    expect(weight('Expression', 'viseme_aa')).toBeCloseTo(1)
    expect(weight('Mouth', 'jawOpen')).toBeCloseTo(0)
    expect(
      new Vector3(0, 0, 1).applyQuaternion(model.getObjectByName('Head')!.quaternion).x,
    ).toBeGreaterThan(0.25)
    mixer.setTime(1.6)
    expect(weight('Expression', 'viseme_aa')).toBe(0)
    const bodyHead = body.tracks.find((t) => t.name === 'Head.quaternion')!
    expect(
      model
        .getObjectByName('Head')!
        .quaternion.angleTo(
          new Quaternion().fromArray(bodyHead.InterpolantFactoryMethodLinear().evaluate(1.6)),
        ),
    ).toBeLessThan(0.004)
    const long = composePerformance(model, body, face, {
      ...voice,
      duration: 5,
      times: Float32Array.of(0, 0.5, 5),
    })
    expect(long.duration).toBe(5)
    expect(
      long.tracks.find((t) => t.name === 'Expression.morphTargetInfluences')!.times.at(-1),
    ).toBe(5)
    const donor = importedMotion(model, model, clip)!
    expect(donor.tracks.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        'Hips.position',
        'RightHand.quaternion',
        'Expression.morphTargetInfluences',
      ]),
    )
    expect(donor.tracks.some((t) => t.name.startsWith('Hair'))).toBe(false)
  } finally {
    mixer.stopAllAction()
    disposeAvatar(model)
  }
})
