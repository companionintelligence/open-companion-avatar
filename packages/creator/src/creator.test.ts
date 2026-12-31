import { AnimationMixer, Mesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { afterEach, expect, it, vi } from 'vitest'
import {
  animationClips,
  createAvatar,
  disposeAvatar,
  exportGlb,
  families,
  bipeds,
  isRecipe,
  poseAvatar,
  randomRecipe,
  starter
} from './index'
import { exportVrm } from './vrm'

afterEach(() => vi.unstubAllGlobals())
function fileReader() {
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
}

it('reproduces seeded recipes, bounds every parameter and refuses unknown input', () => {
  for (const family of families) {
    const chosen = randomRecipe(family, 'seed')
    expect(randomRecipe(family, 'seed')).toEqual(chosen)
    expect(chosen.family).toBe(family)
    expect(isRecipe(JSON.parse(JSON.stringify(chosen)))).toBe(true)
    for (const patch of [
      { height: 101 },
      { headSize: 1.2 },
      { build: NaN },
      { earSize: -101 },
      { eyeSize: null },
      { outfit: 'hat' },
      { hair: 'other' },
      { family: 'unknown' },
      { version: 2 },
      { top: 'red' },
      { glasses: 1 },
      { url: 'https://example.org' }
    ]) {
      expect(isRecipe({ ...chosen, ...patch })).toBe(false)
    }
  }
  expect(() => createAvatar({ ...starter('robot'), shoes: 'file:' })).toThrow(/Invalid/)
})

it.each(bipeds)('drives %s from a neutral rig and restores the bind pose after sampling', (family) => {
  const r = starter(family),
    rig = createAvatar(r)
  const wrist = rig.getObjectByName('RightHand')!,
    pos = () => wrist.getWorldPosition(new Vector3())
  const start = pos()
  const eyes = rig.getObjectByName('Eyes') as Mesh
  const blink = () => eyes.morphTargetInfluences![eyes.morphTargetDictionary!.eyeBlinkLeft]
  poseAvatar(rig, 1, 'idle', 'blink')
  expect(pos().y).toBeLessThan(start.y - 0.2)
  expect(blink()).toBe(1)
  expect(animationClips(rig).every((c) => c.validate())).toBe(true)
  expect(pos().distanceTo(start)).toBeLessThan(1e-5)
  expect(blink()).toBe(0)
  const cleanup = vi.spyOn(eyes.geometry, 'dispose')
  disposeAvatar(rig)
  expect(cleanup).toHaveBeenCalledOnce()
})

it.each(bipeds)('reopens %s as a self-contained GLB with working joint and facial tracks', async (family) => {
  fileReader()
  const recipe = starter(family)
  const data = await exportGlb(recipe, true)
  const { animations, scene, parser } = await new GLTFLoader().parseAsync(data, '')
  expect(animations.map((a) => a.name)).toEqual(['Idle', 'Wave', 'Walk', 'Talk'])
  expect(scene.userData.avatarWorkshop).toEqual(recipe)
  expect(parser.json.buffers).toHaveLength(1)
  expect(parser.json.buffers[0].uri).toBeUndefined()
  expect(parser.json.images).toBeUndefined()
  const mixer = new AnimationMixer(scene)
  mixer.clipAction(animations[3]).play()
  mixer.setTime(0.21)
  const mouth = scene.getObjectByName('Expression') as Mesh
  expect(mouth.morphTargetInfluences![mouth.morphTargetDictionary!.jawOpen]).toBeGreaterThan(0.1)
  const shoulder = scene.getObjectByName('RightArm')!.quaternion
  const before = shoulder.clone()
  mixer.stopAllAction()
  mixer.clipAction(animations[1]).play()
  mixer.setTime(1.1)
  expect(before.angleTo(shoulder)).toBeGreaterThan(0.01)
})

it.each(['personal', 'community', 'commercial'] as const)(
  'sets VRM permissions only on explicit export (%s)',
  async (access) => {
    fileReader()
    const binary = await exportVrm(starter('person'), 'Author', access)
    const json = JSON.parse(
      new TextDecoder().decode(new Uint8Array(binary, 20, new DataView(binary).getUint32(12, true)))
    )
    expect(json.extensions.VRMC_vrm.meta).toMatchObject({
      avatarPermission: access === 'personal' ? 'onlyAuthor' : 'everyone',
      allowRedistribution: access !== 'personal',
      modification: access === 'personal' ? 'prohibited' : 'allowModificationRedistribution',
      commercialUsage: access === 'commercial' ? 'corporation' : 'personalNonProfit'
    })
    expect(json.scenes[0].extras.avatarWorkshop).not.toHaveProperty('author')
  }
)

it('requires a bounded, deliberate VRM author and omits motion in rest GLBs', async () => {
  fileReader()
  for (const author of ['   ', 'a\nb', 'a'.repeat(81)])
    await expect(exportVrm(starter('person'), author)).rejects.toThrow(/author/)
  const glb = await exportGlb(starter('rabbit'))
  const rig = await new GLTFLoader().parseAsync(glb, '')
  expect(rig.animations).toHaveLength(0)
})
