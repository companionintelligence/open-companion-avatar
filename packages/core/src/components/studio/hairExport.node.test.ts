import { bakeHairMotion, createAvatar, disposeAvatar, exportGlb, starter } from '@ci-avatar/creator'
import { VRMSpringBoneLoaderPlugin } from '@pixiv/three-vrm'
import { AnimationClip, Quaternion, QuaternionKeyframeTrack } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fromRecipe } from './design'
import { exportModel } from './exportModel'
const recipe = { ...starter('person'), hair: 'braids' as const }

beforeEach(() => {
  vi.stubGlobal(
    'FileReader',
    class {
      result?: ArrayBuffer
      onloadend?: () => void
      async readAsArrayBuffer(blob: Blob) {
        this.result = await blob.arrayBuffer()
        this.onloadend?.()
      }
    }
  )
})
afterEach(() => vi.unstubAllGlobals())

const loader = () => new GLTFLoader().register((parser) => new VRMSpringBoneLoaderPlugin(parser))

function expectHairTracks(clip: AnimationClip) {
  const tracks = clip.tracks.filter((t) => t.name.startsWith('Hair'))
  expect(tracks).toHaveLength(8)
  for (const track of tracks) {
    expect(track.name).toMatch(/^Hair(Left|Right)_[0-3]\.quaternion$/)
    expect(track.values.every(Number.isFinite)).toBe(true)
    expect(track.values.some((v, i) => Math.abs(v - track.values[i % 4]) > 0.0001)).toBe(true)
  }
}
it('provides live hair guides in a rest GLB and sampled hair on each animated GLB clip', async () => {
  const { userData, animations, parser } = await loader().parseAsync(await exportGlb(recipe), '')
  expect(animations).toHaveLength(0)
  expect(parser.json.extensionsUsed).toContain('VRMC_springBone')
  expect(userData.vrmSpringBoneManager.joints.size).toBe(8)
  const animated = await loader().parseAsync(await exportGlb(recipe, true), '')
  expect(animated.parser.json.extensions?.VRMC_springBone).toBeUndefined()
  expect(animated.animations).toHaveLength(4)
  animated.animations.forEach(expectHairTracks)
})
it('keeps Studio cloth and braid springs independent with remapped collider indices', async () => {
  const rest = await exportModel(fromRecipe(recipe))
  const { parser, userData, scene } = await loader().parseAsync(await rest.arrayBuffer(), '')
  const json = parser.json
  const ext = json.extensions.VRMC_springBone
  expect(scene.userData.avatarWorkshop).toEqual(recipe)
  expect(userData.vrmSpringBoneManager.joints.size).toBeGreaterThan(8)
  const hair = ext.springs.filter((s: { name: string }) => s.name.startsWith('Hair'))
  expect(hair).toHaveLength(2)
  for (const s of hair) {
    const [group] = s.colliderGroups
    expect(group).toBeGreaterThan(0)
    expect(ext.colliderGroups[group].colliders.map((id: number) => json.nodes[ext.colliders[id].node].name)).toEqual([
      'Head',
      'Spine2'
    ])
    s.joints.forEach(({ node }: { node: number }, i: number) => expect(json.nodes[node].name).toBe(s.name + '_' + i))
  }
  const clip = await exportModel(fromRecipe(recipe), 'cloth', undefined, true)
  const reopened = await loader().parseAsync(await clip.arrayBuffer(), '')
  expectHairTracks(reopened.animations[0])
  const live = reopened.parser.json.extensions.VRMC_springBone
  expect(live.springs.length).toBe(ext.springs.length - 2)
  expect(live.springs.some((s: { name: string }) => s.name.startsWith('Hair'))).toBe(false)
})
it('omits all hair guides when motion is turned off', async () => {
  const { parser } = await loader().parseAsync(await exportGlb({ ...recipe, hairMotion: 0 }), '')
  expect(parser.json.extensions?.VRMC_springBone).toBeUndefined()
})
it('keeps authored guide tracks and still samples independent locks', () => {
  const scene = createAvatar(recipe)
  const prior = scene.getObjectByName('HairLeft_0')!.rotateZ(0.27).quaternion.clone()
  const authored = new QuaternionKeyframeTrack('HairLeft_0.quaternion', [0, 1], [0, 0, 0, 1, 0.6, 0, 0, 0.8])
  const head = new QuaternionKeyframeTrack('Head.quaternion', [0, 1], [0, 0, 0, 1, 0, 0.28, 0, 0.96])
  const source = new AnimationClip('Style', 1, [authored, head])
  const baked = bakeHairMotion(scene, source)
  expect(baked.tracks.filter((t) => t.name === authored.name)).toEqual([authored])
  expect(baked.tracks.some((t) => t.name === 'HairRight_0.quaternion')).toBe(true)
  expect(baked.tracks.filter((t) => t.name.startsWith('HairLeft'))).toHaveLength(1)
  expect(source.tracks).toHaveLength(2)
  expect(scene.getObjectByName('HairLeft_0')!.quaternion.angleTo(prior)).toBeCloseTo(0, 5)
  expect(scene.getObjectByName('Head')!.quaternion.angleTo(new Quaternion())).toBeCloseTo(0)
  disposeAvatar(scene)
})
it('plays recorded Studio hair alongside baked garment morphs without requiring a spring runtime', async () => {
  const result = await exportModel(fromRecipe(recipe), 'cloth')
  const reopened = await new GLTFLoader().parseAsync(await result.arrayBuffer(), '')
  const [clip] = reopened.animations
  expectHairTracks(clip)
  expect(clip.tracks.some((t) => t.name.endsWith('.morphTargetInfluences'))).toBe(true)
  expect(reopened.parser.json.extensions?.VRMC_springBone).toBeUndefined()
}, 30000)
