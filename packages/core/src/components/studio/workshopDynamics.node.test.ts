import { exportGlb, outfits, starter } from '@ci-avatar/creator'
import { exportVrm } from '@ci-avatar/creator/vrm'
import { VRMLoaderPlugin, VRMSpringBoneLoaderPlugin, type VRM, type VRMSpringBoneManager } from '@pixiv/three-vrm'
import { SkinnedMesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { openPreviewRig, bindRigTakes } from './previewRig'
import { inspectRig, openRig } from './importRig'
import { attachCloth } from './liveCloth'
import { exportTake } from './exportModel'
import { freeModel } from '../scene/avatar/modelMemory'

const recipe = {
  ...starter('person'),
  hair: 'braids' as const,
  outfit: 'tunic' as const,
  clothMotion: 85,
  hairMotion: 65
}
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

// The extension is exercised by an independent player. Ignore the bundled
// clips and apply a new performance that did not exist when exporting.
it.each(outfits)('responds to a new performance in the Pixiv GLB and VRM loaders with the %s', async (outfit) => {
  const design = { ...recipe, outfit }
  for (const format of ['live', 'vrm']) {
    const data = format === 'live' ? await exportGlb(design, 'live') : await exportVrm(design, 'Demo')
    const loader = new GLTFLoader().register((p) =>
      format === 'live' ? new VRMSpringBoneLoaderPlugin(p) : new VRMLoaderPlugin(p)
    )
    const { scene, userData, animations } = await loader.parseAsync(data, '')
    try {
      expect(animations).toHaveLength(format === 'live' ? 4 : 0)
      for (const clip of animations) expect(clip.tracks.some((t) => /^(Hair|Hem_)/.test(t.name))).toBe(false)
      const vrm = userData.vrm as VRM | undefined
      const springs = (vrm?.springBoneManager ?? userData.vrmSpringBoneManager) as VRMSpringBoneManager
      expect(springs.joints.size).toBe(32)
      const pelvis = scene.getObjectByName('Hips')!
      const hips = vrm?.humanoid.getNormalizedBoneNode('hips') ?? pelvis
      const head = vrm?.humanoid.getNormalizedBoneNode('head') ?? scene.getObjectByName('Head')!
      const braid = scene.getObjectByName('HairLeft_0')!
      const top = scene.getObjectByName('Top') as SkinnedMesh
      const step = () => {
        scene.updateMatrixWorld(true)
        if (vrm) vrm.update(1 / 60)
        else springs.update(1 / 60)
      }
      const edge = () => pelvis.worldToLocal(top.getVertexPosition(0, new Vector3()).applyMatrix4(top.matrixWorld))
      for (let i = 0; i < 48; i++) step()
      const origin = edge(),
        start = braid.quaternion.clone()
      let distance = 0,
        angle = 0
      for (let i = 0; i < 120; i++) {
        hips.position.x = 0.037 * Math.sin(0.173 * i)
        hips.rotation.set(0, 0.24 * Math.sin(0.19 * i), 0.17 * Math.sin(0.117 * i))
        head.rotation.y = 0.21 * Math.sin(0.29 * i)
        step()
        distance = Math.max(distance, edge().distanceTo(origin))
        angle = Math.max(angle, braid.quaternion.angleTo(start))
      }
      expect(distance).toBeGreaterThan(0.001)
      expect(angle).toBeGreaterThan(0.03)
    } finally {
      freeModel(scene)
    }
  }
})

it('lets Studio own the imported cloth, preserves embedded hair and keeps donor hair off a replacement take', async () => {
  const baked = new File([await exportGlb(recipe, true)], 'source.glb')
  const download = (await inspectRig(baked)).file
  expect(download).toBe(baked)
  const original = await new GLTFLoader().parseAsync(await download.arrayBuffer(), '')
  try {
    expect(original.scene.getObjectByName('Hem_0_0')).toBeDefined()
    expect(original.animations[0].tracks.some((t) => t.name.startsWith('Hem_'))).toBe(true)
  } finally {
    freeModel(original.scene)
  }
  const live = new File([await exportGlb(recipe, 'live')], 'live.glb')
  const { gltf, embedded } = await openPreviewRig(baked)
  const target = await openRig(live)
  try {
    expect(embedded!.tracks.some((t) => t.name.startsWith('HairLeft_'))).toBe(true)
    expect(embedded!.tracks.some((t) => t.name.startsWith('Hem_'))).toBe(false)
    expect(gltf.scene.userData.avatarWorkshop).toEqual(recipe)
    expect(target.scene.getObjectByName('Hem_0_0')).toBeUndefined()
    for (const clip of bindRigTakes(gltf, target.scene)) {
      expect(clip.tracks.some((t) => t.name === 'Hips.position')).toBe(true)
      expect(clip.tracks.some((t) => t.name.startsWith('HairLeft_'))).toBe(false)
    }
  } finally {
    freeModel(gltf.scene)
    freeModel(target.scene)
  }
  const result = await exportTake(live, baked, undefined, true)
  const { parser, scene, animations } = await new GLTFLoader().parseAsync(await result.arrayBuffer(), '')
  try {
    expect(scene.userData.avatarWorkshop).toEqual(recipe)
    expect(scene.getObjectByName('Hem_0_0')).toBeUndefined()
    expect(scene.userData.companionSpringRig.version).toBe(1)
    expect(
      parser.json.extensions.VRMC_springBone.springs.some((s: { name: string }) => s.name.startsWith('Shirt_'))
    ).toBe(true)
    expect(animations[0].tracks.some((t) => t.name.startsWith('Hem_'))).toBe(false)
    expect(animations[0].tracks.some((t) => t.name.startsWith('HairLeft_'))).toBe(true)
  } finally {
    freeModel(scene)
  }
})

it('simulates the fitted top once and keeps the Studio lower garment active', async () => {
  const rig = await openRig(new File([await exportGlb(recipe, 'live')], 'outfit.glb'))
  const top = rig.scene.getObjectByName('Wolf3D_Outfit_Top') as SkinnedMesh
  const bottom = rig.scene.getObjectByName('Wolf3D_Outfit_Bottom') as SkinnedMesh
  const before = bottom.geometry.attributes.position.array.slice()
  const live = attachCloth(rig.scene)
  try {
    live.setBreeze(100)
    for (let i = 0; i < 20; i++) live.update(1 / 60)
    expect(top.getObjectByName('Wolf3D_Outfit_Top_Fabric')).toBeDefined()
    expect(bottom.geometry.attributes.position.array.some((v, i) => Math.abs(v - before[i]) > 0.00001)).toBe(true)
    live.setFabric('Off')
    expect(bottom.geometry.attributes.position.array).toEqual(before)
    expect(top.getObjectByName('Wolf3D_Outfit_Top_Fabric')).toBeUndefined()
  } finally {
    live.reset()
    freeModel(rig.scene)
  }
})

it('restores the same garment and trim influences as a design without hem bones', async () => {
  const moving = await openRig(new File([await exportGlb(recipe, 'live')], 'live.glb'))
  const reference = await openRig(new File([await exportGlb({ ...recipe, clothMotion: 0 })], 'base.glb'))
  try {
    for (const name of ['Wolf3D_Outfit_Top', 'Details']) {
      const active = moving.scene.getObjectByName(name) as SkinnedMesh
      const base = reference.scene.getObjectByName(name) as SkinnedMesh
      const a = active.geometry.attributes,
        b = base.geometry.attributes
      expect(active.skeleton.bones.map((j) => j.name)).toEqual(base.skeleton.bones.map((j) => j.name))
      expect(a.skinWeight.count).toEqual(b.skinWeight.count)
      for (let i = 0; i < a.skinWeight.array.length; i++) {
        if (a.skinIndex.array[i] >= active.skeleton.bones.length) throw new Error('Out-of-range skin joint')
        if (
          Math.abs(a.skinWeight.array[i] - b.skinWeight.array[i]) > 1e-6 ||
          (b.skinWeight.array[i] > 0 && a.skinIndex.array[i] !== b.skinIndex.array[i])
        )
          throw new Error('Skin mismatch at ' + name + ' ' + i)
      }
    }
  } finally {
    freeModel(moving.scene)
    freeModel(reference.scene)
  }
})
