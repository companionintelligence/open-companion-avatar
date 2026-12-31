import { Mesh, Scene, SkinnedMesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRMSpringBoneLoaderPlugin, type VRM, type VRMSpringBoneManager } from '@pixiv/three-vrm'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import {
  exportGlb,
  bipeds as families,
  starter,
  people,
  animationClips,
  updateHair,
  registerHairSprings,
  bakePortraitCloth,
  createAvatar,
  sparseExpressions,
  disposeAvatar
} from '@ci-avatar/creator'
import { exportVrm } from '@ci-avatar/creator/vrm'
import { inspectRig, openRig } from './importRig'
import { assemble } from './assemble'
import { start, changeFace, fromRecipe, importDesign, isDesign, shuffle } from './design'
import { bakeCloth } from './bakeCloth'
import { exportModel } from './exportModel'
import { openPreviewRig } from './previewRig'
import { activateCloth } from './liveCloth'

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

it.each(people.filter(({ recipe }) => recipe.portrait!.cut !== 'none'))(
  'keeps $name’s groom at rest and reacts to a new turn in an independent spring loader',
  async ({ recipe }) => {
    const scene = createAvatar(recipe)
    scene.traverse((o) => {
      if (o instanceof Mesh) {
        o.material.map = null
        o.material.roughnessMap = null
        o.material.metalnessMap = null
      }
    })
    const writer = new GLTFExporter()
    sparseExpressions(writer)
    registerHairSprings(writer, recipe)
    const bytes = (await writer.parseAsync(scene, { binary: true, trs: true })) as ArrayBuffer
    disposeAvatar(scene)
    const loaded = await new GLTFLoader().register((p) => new VRMSpringBoneLoaderPlugin(p)).parseAsync(bytes, '')
    const springs = loaded.userData.vrmSpringBoneManager as VRMSpringBoneManager
    const head = loaded.scene.getObjectByName('Head')!
    const hair = loaded.scene.getObjectByName('HairFibres') as SkinnedMesh
    // Compare in skull-local space so movement measures bending alone.
    const sample = () =>
      Array.from({ length: Math.floor(hair.geometry.attributes.position.count / 67) }, (_, i) =>
        head.worldToLocal(hair.getVertexPosition(i * 67, new Vector3()).applyMatrix4(hair.matrixWorld))
      )
    const start = sample()
    const peak = () => Math.max(...sample().map((p, i) => p.distanceTo(start[i])))
    const step = () => {
      loaded.scene.updateMatrixWorld(true)
      springs.update(1 / 60)
    }
    try {
      for (let i = 0; i < 48; i++) step()
      expect(peak()).toBeLessThan(0.007)
      let moved = 0
      for (let i = 0; i < 60; i++) {
        head.rotation.y = 0.21 * Math.sin(0.29 * i)
        step()
        if (i % 5 === 0) moved = Math.max(moved, peak())
      }
      expect(moved).toBeGreaterThan(recipe.portrait!.cut === 'waves' ? 0.012 : 0.0002)
      expect(moved).toBeLessThan(0.07)
    } finally {
      disposeAvatar(new Scene().add(loaded.scene))
    }
  }
)

it.each([false, true])(
  'reopens a fitted portrait with facial animation and optional live cloth (%s)',
  async (tagged) => {
    const recipe = people[0].recipe
    // This Node test exercises the real geometry, weights and sparse animation.
    // Only the browser test encodes the WebGL textures.
    const scene = createAvatar(recipe)
    scene.traverse((o) => {
      if (o instanceof Mesh) {
        o.material.map = null
        o.material.roughnessMap = null
      }
    })
    if (!tagged) delete scene.getObjectByName('Wardrobe')!.userData.workshopFabric
    const exporter = new GLTFExporter()
    sparseExpressions(exporter)
    const animations = animationClips(scene)
    expect(animations.every((c) => c.tracks.some((t) => t.name.startsWith('HairGuide')))).toBe(true)
    if (tagged) {
      await bakePortraitCloth(scene, animations)
      expect(animations.every((c) => c.tracks.some((t) => t.name === 'Wardrobe.morphTargetInfluences'))).toBe(true)
    }
    const binary = (await exporter.parseAsync(scene, { binary: true, animations })) as ArrayBuffer
    disposeAvatar(scene)
    const file = new File([binary], 'character.glb')
    expect(await inspectRig(file)).toMatchObject({ workshop: recipe, live: tagged, hasTake: true })
    const { gltf, embedded, live } = await openPreviewRig(file)
    live.update(1 / 30)
    expect(!!gltf.scene.getObjectByName('Wolf3D_Outfit_Top_Fabric')).toBe(tagged)
    live.reset()
    expect(gltf.scene.getObjectByName('Wolf3D_Outfit_Top_Fabric')).toBeUndefined()
    expect(embedded?.name).toBe('Idle')
    expect(embedded!.tracks.some((t) => t.name.startsWith('HairGuide'))).toBe(false)
    const strands = gltf.scene.getObjectByName('HairFibres') as SkinnedMesh
    updateHair(gltf.scene, 0, true)
    updateHair(gltf.scene, 0.08, false, 16)
    expect(strands.skeleton.bones.slice(1).some((b) => Math.abs(b.quaternion.w) < 0.99998)).toBe(true)
    updateHair(gltf.scene, 0, true)
    if (tagged) {
      // Studio drops only the recorded cloth before handing the new pose to the solver.
      expect(
        gltf.animations.flatMap((c) => c.tracks).some((t) => t.name === 'Wardrobe.morphTargetInfluences')
      ).toBe(false)
      const recorded = await bakeCloth(gltf.scene, live.settings, embedded!)
      const track = 'Wolf3D_Outfit_Top.morphTargetInfluences'
      expect(recorded.tracks.filter((t) => t.name === track)).toHaveLength(1)
      expect(embedded!.tracks.some((t) => t.name === track)).toBe(false)
    }
    const face = gltf.scene.getObjectByName('Expression') as SkinnedMesh
    expect(face.morphTargetDictionary!.viseme_aa).toBeDefined()
    expect(face.skeleton.bones).toHaveLength(64)
    expect(gltf.animations.at(-1)?.tracks.some((t) => t.name === 'Expression.morphTargetInfluences')).toBe(true)
  },
  20000
)

it.each(families)(
  'opens the %s T-pose and expressions through the independent three-vrm loader',
  async (family) => {
    const binary = await exportVrm(starter(family), '  Local creator  ')
    const loader = new GLTFLoader()
    loader.register((parser) => new VRMLoaderPlugin(parser))
    const { userData, parser, animations, scene } = await loader.parseAsync(binary, '')
    const vrm = userData.vrm as VRM
    expect(vrm).toBeDefined()
    expect(animations).toHaveLength(0)
    const data = parser.json.extensions.VRMC_vrm
    expect(data.meta).toMatchObject({
      authors: ['Local creator'],
      avatarPermission: 'onlyAuthor',
      commercialUsage: 'personalNonProfit',
      allowRedistribution: false
    })
    expect(Object.keys(data.humanoid.humanBones)).toHaveLength(54)
    expect(Object.keys(data.expressions.preset)).toHaveLength(16)
    expect(vrm.humanoid.getNormalizedBoneNode('hips')).toBeTruthy()
    expect(vrm.humanoid.getRawBoneNode('leftLittleDistal')?.name).toBe('LeftHandPinky3')
    const eyes = scene.getObjectByName('Eyes') as Mesh
    const blink = eyes.morphTargetDictionary!.eyeBlinkLeft
    vrm.expressionManager!.setValue('blink', 1)
    vrm.update(1 / 60)
    expect(eyes.morphTargetInfluences![blink]).toBe(1)
  }
)

it.each(families)(
  'accepts %s recipes without consulting the model library and reopens animated GLB',
  async (family) => {
    const r = starter(family)
    const design = await importDesign(new File([JSON.stringify(r)], 'recipe.json'))
    expect(design.workshop).toEqual(r)
    expect(isDesign(design)).toBe(true)
    expect(isDesign({ ...design, cape: true })).toBe(false)
    expect(isDesign({ ...design, fit: {} })).toBe(false)
    expect(isDesign(shuffle(design))).toBe(true)
    expect(shuffle(design).workshop?.family).toBe(family)
    const load = vi.fn()
    const { gltf } = await assemble(design, load)
    expect(load).not.toHaveBeenCalled()
    expect(gltf.scene.getObjectByName('Wolf3D_Outfit_Top')).toBeInstanceOf(SkinnedMesh)
    const speech = (gltf.scene.getObjectByName('Expression') as Mesh).morphTargetDictionary!
    expect(Object.keys(speech)).toEqual(expect.arrayContaining(['jawOpen', 'viseme_PP', 'mouthClose']))
    const file = new File([await exportGlb(r, true)], family + '.glb')
    expect(await inspectRig(file)).toMatchObject({ workshop: r, live: true, hasTake: true })
    const { embedded, live } = await openPreviewRig(file)
    expect(embedded?.name).toBe('Idle')
    live.update(1 / 60)
  }
)

it('uses one motion and clothing frame per recipe, independent of the previous library character', () => {
  const r = starter('robot')
  const before = { ...start, name: 'Copper', breeze: 82 }
  expect(fromRecipe(r, changeFace(before, 'Toby'))).toEqual(fromRecipe(r, before))
  expect(fromRecipe(r, before)).toMatchObject({ name: 'Copper', breeze: 82 })
})

it('keeps editable metadata and live cloth on a full Studio model export', async () => {
  const r = starter('fox')
  const file = new File([await exportModel(fromRecipe(r))], 'fox.glb')
  expect(await inspectRig(file)).toMatchObject({ workshop: r, live: true, hasTake: false })
  const { scene, parser } = await openRig(file)
  expect(scene.userData.companionClothSolver.version).toBe(1)
  expect(parser.json.asset.copyright ?? '').not.toContain('Ready Player Me')
})

it.each([people[0], people.find(({ recipe }) => recipe.earrings === 'stars')!])(
  'runs $name’s fitted Workshop GLB in the portable and Three.js cloth adapters',
  async ({ recipe }) => {
    const bytes = await exportGlb(
      recipe,
      'live',
      undefined,
      (scene) => {
        scene.traverse((o) => {
          if (o instanceof Mesh)
            for (const m of [o.material].flat()) {
              m.map = m.roughnessMap = m.metalnessMap = m.normalMap = null
            }
        })
        const motion = animationClips(scene)[1]
        motion.name = 'Performance'
        return motion
      },
      13
    )
    const gltf = await new GLTFLoader().parseAsync(bytes, '')
    const solver = activateCloth(gltf)
    expect(solver.breeze).toBe(65)
    solver.update(1 / 30)
    solver.reset()
    const { readStudioGLB, createCloth, createPose } = await import('../../../studio-assets/CompanionClothPortable.mjs')
    if (recipe.earrings === 'stars') {
      const charms = gltf.scene.getObjectByName('Charms') as Mesh
      expect(charms.geometry.index).toBeNull()
      expect(charms.geometry.attributes.position.count % 3).toBe(0)
    }
    const model = readStudioGLB(bytes)
    expect(gltf.parser.json.extensionsUsed).toContain('KHR_materials_clearcoat')
    expect(model.settings.breeze).toBe(65)
    expect(model.clips.at(-1)?.name).toBe('Performance')
    const cloth = createCloth(model)
    const pose = createPose(model)
    const result = cloth.update(1 / 60, pose.sample(model.clips.at(-1)!, 1))
    expect(result[0].positions.every(Number.isFinite)).toBe(true)
    expect(result[0].name).toBe('Wolf3D_Outfit_Top')
    // Even a host without VRM support can drive the two solid hair layers
    // on a held pose. Exercise the exact GLB buffers, including normalized
    // byte skin weights, without mutating the instance shared by other hosts.
    const still = pose.sample(model.clips[0], 0)
    const copy = createCloth(model)
    cloth.reset()
    cloth.setFabric('Off')
    cloth.setBreeze(100)
    for (let i = 0; i < 9; i++) cloth.update(1 / 60, still)
    expect(cloth.strands.size).toBe(2)
    for (const [node, layer] of cloth.strands) {
      const mesh = model.meshes.find((m) => m.node === node)!
      expect(['HairFibres', 'HairWisps']).toContain(mesh.name)
      const untouched = copy.strands.get(node)!
      let changed = 0
      for (let i = 0; i < layer.positions.length; i += 3) {
        const delta = Math.hypot(
          layer.positions[i] - mesh.positions[i],
          layer.positions[i + 1] - mesh.positions[i + 1],
          layer.positions[i + 2] - mesh.positions[i + 2]
        )
        if (mesh.weights[(4 * i) / 3] === 1 && delta !== 0) throw Error('Detached portable hair root')
        if (!(delta < 0.004)) throw Error('Unbounded portable strand')
        if (delta > 0.00001) changed++
      }
      expect(changed).toBeGreaterThan(1000)
      expect(untouched.version).toBe(0)
      expect(untouched.positions.every((v, i) => v === mesh.positions[i])).toBe(true)
    }
    cloth.reset()
    for (const [node, layer] of cloth.strands) {
      const rest = copy.strands.get(node)!.positions
      expect(layer.positions.every((v, i) => v === rest[i])).toBe(true)
    }
  },
  30000
)
