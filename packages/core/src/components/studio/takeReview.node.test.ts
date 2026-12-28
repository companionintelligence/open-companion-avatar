import { readFileSync } from 'node:fs'
import { AnimationClip, Object3D, Texture, VectorKeyframeTrack } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { describe, expect, it } from 'vitest'
import { handFixture } from '../../../../../tests/support/handcraft'
import { handcraftClips } from './handcraft'
import { humanMotion } from './humanMotion'
import { npy, pose } from './humanMotion.fixture'
import { retarget } from './retarget'
import { reviewTake } from './takeReview'

describe('Studio take review', () => {
  it('measures on the scaled rig, keeps the last sample and restores the pose', () => {
    const rig = new Object3D()
    rig.scale.setScalar(1.5)
    const hips = new Object3D(),
      a = new Object3D(),
      b = new Object3D()
    hips.name = 'Hips'
    a.name = 'LeftHand'
    b.name = 'RightHand'
    rig.add(hips)
    hips.add(a, b)
    const body = humanMotion(npy([pose(), pose()]))
    const clip = new AnimationClip('two steps', 1, [
      new VectorKeyframeTrack('Hips.position', [0, 0.5, 1], [0, 0, 0, 1, 0.4, 0, 1, 0, 1]),
      new VectorKeyframeTrack('LeftHand.position', [0, 1], [0.6, 0, 0, 0.2, 0, 0])
    ])
    const r = reviewTake(rig, clip, body)
    expect(r.bodyPath).toBeCloseTo(3)
    expect(r.closest[0].at).toBe(1)
    expect(r.closest[0].gap).toBeCloseTo(0.3)
    expect(hips.position.length() + a.position.length()).toBe(0)
  })
  it('preserves body travel, wrist motion and the other hand when layering a generated gesture', async () => {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    loader.register(() => ({ name: 'EXT_texture_webp', loadTexture: () => Promise.resolve(new Texture()) }))
    const file = new URL('../../../../../assets/avatars/25-1-3_CI_model_female_Cara.hd.glb', import.meta.url)
    const { scene } = await loader.parseAsync(Uint8Array.from(readFileSync(file)).buffer, '')
    const body = humanMotion(npy(Array.from({ length: 40 }, (_, i) => pose(i / 39))))
    body.goals[0] = { arms: [{ action: 'fist', side: 'left', count: 1 }] }
    const base = retarget(body, scene)
    const [left, , right] = handcraftClips(handFixture().buffer)
    const one = retarget({ ...body, fingers: { Right: right } }, scene)
    const both = { ...body, fingers: { Left: left, Right: right } }
    const full = retarget(both, scene)
    expect(full.duration).toBe(2)
    expect(full.tracks.filter((t) => /Hand\w+\d\.quaternion/.test(t.name))).toHaveLength(30)
    expect(new Set(full.tracks.map((t) => t.name)).size).toBe(full.tracks.length)
    for (const original of base.tracks) {
      const key = original.name
      const compare = key.startsWith('LeftHand') && /\d\./.test(key) ? one : full
      expect(compare.tracks.find((t) => t.name === key)?.values).toEqual(original.values)
    }
    const result = reviewTake(scene, full, both)
    expect(result.closest.map((p) => p.view)).toEqual(['Body', 'Left hand', 'Right hand'])
    expect(result.closest.every((p) => p.gap >= 0 && p.gap < 1 && p.at >= 0 && p.at <= 2)).toBe(true)
    expect(reviewTake(scene, full, both)).toEqual(result)
    expect(() => retarget({ ...body, fingers: { Right: left } }, scene)).toThrow(/handedness/)
  })
})
