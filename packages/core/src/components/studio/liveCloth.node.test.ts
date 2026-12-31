import { readFileSync } from 'node:fs'
import {
  Mesh,
  MeshStandardMaterial,
  Texture,
  AnimationClip,
  AnimationMixer,
  Bone,
  type Object3D,
  Scene,
  Skeleton,
  SkinnedMesh,
  VectorKeyframeTrack
} from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AvatarState, setSelectedAvatarModel } from '../scene/avatar/avatarState'
import { bakeCloth } from './bakeCloth'
import { addCape, rowSize } from './cape'
import { buildClothData, isGarment, readClothData, type ClothData } from './clothData'
import { changeFace, frames, start, type Design, type Outfit } from './design'
import * as assembler from './assemble'
import { exportModel, exportTake, prepareExport } from './exportModel'
import { loadGenerator } from './motionInference'
import { importRig, openRig } from './importRig'
import { activateCloth } from './liveCloth'
import { discardPreview, localRig, rememberRig } from './sessionRig'

function mockFileReader() {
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

const sweep = (x: number) =>
  new AnimationClip('Sweep', 0.4, [new VectorKeyframeTrack('Hips.position', [0, 0.4], [0, 0, 0, x, 0, 0])])

// Tiny skin with a real Studio cape. Exercise the actual binary encoder,
// self-contained importer and scene activation used by the avatar renderer.
async function makeFile() {
  const scene = new Scene(),
    hips = new Bone(),
    spine = new Bone(),
    eye = new Bone()
  hips.name = 'Hips'
  spine.name = 'Spine2'
  eye.name = 'LeftEye'
  eye.position.y = 1.63
  spine.position.y = 1.4
  hips.add(spine, eye)
  const donor = new SkinnedMesh()
  scene.add(hips, donor)
  scene.updateMatrixWorld(true)
  donor.bind(new Skeleton([hips, spine, eye]))
  addCape(donor, start)
  scene.remove(donor)
  const clip = await bakeCloth(scene, start, sweep(0.15))
  prepareExport(scene, start)
  mockFileReader()
  try {
    const bytes = await new GLTFExporter().parseAsync(scene, { binary: true, trs: true, animations: [clip] })
    return new File([bytes as ArrayBuffer], 'private.glb')
  } finally {
    vi.unstubAllGlobals()
  }
}

const capeOf = (scene: Object3D) => scene.getObjectByName('Studio_Cape') as SkinnedMesh

describe('Studio GLBs in Companion', () => {
  let file: File
  beforeAll(async () => {
    file = await makeFile()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('loads declared constraints and replaces recorded weights before playing new animation', async () => {
    const gltf = await openRig(file)
    const data: ClothData = gltf.scene.userData.companionClothSolver
    expect(data).toMatchObject({ version: 1, solver: 'position-based', stepHz: 60, gravityY: -9.81 })
    const cape = capeOf(gltf.scene),
      position = cape.geometry.attributes.position
    const panel = data.panels[0]
    expect(panel.node).toBe(cape.name)
    expect(panel.vertices).toHaveLength(position.count)
    expect(panel.inverseMass.slice(0, rowSize)).toEqual(Array(rowSize).fill(0))
    expect(panel.stretchPairs.length).toBeGreaterThan(position.count)
    expect(panel.bendPairs.length).toBeGreaterThan(0)
    expect(gltf.animations[0].tracks.some((t) => t.name.endsWith('morphTargetInfluences'))).toBe(true)
    const live = activateCloth(gltf)
    expect(gltf.animations[0].tracks.map((t) => t.name)).toEqual(['Hips.position'])
    expect(cape.morphTargetInfluences).toBeUndefined()
    const rest = position.array.slice()
    const mixer = new AnimationMixer(gltf.scene)
    const run = (x: number) => {
      mixer.clipAction(sweep(x)).play()
      for (let i = 0; i < 15; i++) {
        mixer.update(1 / 60)
        live.update(1 / 60)
      }
      const hem = position.getX(position.count - 1)
      mixer.stopAllAction()
      live.reset()
      expect(position.array).toEqual(rest)
      return hem
    }
    expect(Math.abs(run(0.4) - run(-0.4))).toBeGreaterThan(0.03)
    // Pin the whole panel through the embedded data. A runtime ignoring the
    // file's particle masses would continue simulating a freely swinging hem.
    const pinned = await openRig(file)
    pinned.scene.userData.companionClothSolver.panels[0].inverseMass.fill(0)
    const fixed = activateCloth(pinned)
    fixed.update(1 / 60)
    pinned.scene.getObjectByName('Hips')!.position.x = 0.1
    fixed.update(1 / 60)
    expect(capeOf(pinned.scene).geometry.attributes.position.array).toEqual(rest)
  })

  it('records a replacement file compactly and plays its folds in an ordinary animation mixer', async () => {
    mockFileReader()
    const result = await exportTake(file, file, undefined, 'compact')
    const gltf = await openRig(new File([result], 'replay.glb'))
    const cape = capeOf(gltf.scene)
    const cloth = gltf.animations[0].tracks.filter((t) => t.name === 'Studio_Cape.morphTargetInfluences')
    expect(cloth).toHaveLength(1)
    expect(cloth[0].getValueSize()).toBe(8)
    const mixer = new AnimationMixer(gltf.scene)
    mixer.clipAction(gltf.animations[0]).play()
    mixer.update(0)
    const first = cape.morphTargetInfluences!.slice()
    mixer.update(0.2)
    expect(cape.morphTargetInfluences).not.toEqual(first)
    expect(cape.morphTargetInfluences!.reduce((sum, w) => sum + w, 0)).toBeCloseTo(1, 5)
    mixer.stopAllAction()
    mixer.uncacheRoot(gltf.scene)
  })

  it('refuses invalid references before mutating the fallback, and supports older exports', async () => {
    const gltf = await openRig(file)
    const data: ClothData = gltf.scene.userData.companionClothSolver
    data.panels[0].bendPairs[0] = data.panels[0].vertices.length
    expect(() => activateCloth(gltf)).toThrow(/solver data/)
    expect(capeOf(gltf.scene).morphTargetInfluences?.length).toBeGreaterThan(0)
    delete gltf.scene.userData.companionClothSolver
    delete gltf.scene.userData.companionCloth
    expect(activateCloth(gltf).settings).toEqual({ face: 'Cara', fabric: 'Cotton', breeze: 0 })
  })

  it('holds an applied local file through previews without persisting it or the selection', async () => {
    const prior = AvatarState.get().selectedModel
    const setItem = vi.fn()
    vi.stubGlobal('localStorage', { setItem })
    try {
      const source = await importRig(file)
      setSelectedAvatarModel(source)
      expect(AvatarState.get().selectedModel).toBe(source)
      expect(setItem).not.toHaveBeenCalled()
      expect(localRig(source)).toEqual({ file, face: start.face })
      const preview = rememberRig(file, start.face)
      discardPreview(preview)
      expect(localRig(preview)).toBeUndefined()
      expect(localRig(source)?.file).toBe(file)
      setSelectedAvatarModel(prior)
      expect(localRig(source)).toBeUndefined()
    } finally {
      setSelectedAvatarModel(prior)
    }
  })

  it('rejects external images and buffers before invoking a loader', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    for (const collection of ['images', 'buffers']) {
      const json = JSON.stringify({ asset: { version: '2.0' }, [collection]: [{ uri: 'https://example.org/track' }] })
      const bytes = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4))
      const header = new Uint32Array([0x46546c67, 2, 20 + bytes.length, bytes.length, 0x4e4f534a])
      await expect(openRig(new File([header, bytes], 'unsafe.glb'))).rejects.toThrow(/embedded images and buffers/)
    }
    expect(fetch).not.toHaveBeenCalled()
  })
})

const assembleLocal = (design: Design) =>
  assembler.assemble(design, async (loader, path) => {
    loader.register(() => ({ name: 'EXT_texture_webp', loadTexture: () => Promise.resolve(new Texture()) }))
    return loader.parseAsync(
      Uint8Array.from(readFileSync(new URL('../../../../..' + path, import.meta.url))).buffer,
      ''
    )
  })

for (const group of frames) {
  it.each(Object.keys(group.looks) as Outfit[])(
    'round-trips the constraint graph for the %s outfit',
    async (outfit) => {
      const design = { ...changeFace(start, group.faces[0]), outfit }
      const {
        gltf: { scene }
      } = await assembleLocal(design)
      const parts: SkinnedMesh[] = []
      scene.traverse((node) => {
        if (isGarment(node)) parts.push(node)
      })
      const data = buildClothData(scene, design.face)
      scene.userData.companionClothSolver = JSON.parse(JSON.stringify(data))
      expect(parts).toHaveLength(2)
      expect(readClothData(scene, parts)).toBe(scene.userData.companionClothSolver)
    }
  )
}

it('replaces a Studio take while preserving the skin, solver, attribution and portable joint references', async () => {
  const design = { ...start, cape: true, height: 52, breeze: 60 }
  const rig = await assembleLocal(design)
  // Only replace the browser texture decoder and transport.
  rig.gltf.scene.traverse((node) => {
    if (node instanceof Mesh) node.material = new MeshStandardMaterial()
  })
  const read = (file: string) =>
    Uint8Array.from(readFileSync(new URL('../../../studio-assets/' + file, import.meta.url)))
  const generate = await loadGenerator(read('sprongmotion.wasm').buffer, [read('sprongmotion-14m-v1.gguf')])
  const swing = generate({ prompt: 'wave right hand', seconds: 1, seed: 11 })
  const walk = generate({ prompt: 'walk forward', seconds: 1, seed: 12 })
  const assembly = vi.spyOn(assembler, 'assemble').mockResolvedValueOnce(rig)
  mockFileReader()
  try {
    const source = new File([await exportModel(design)], 'avatar.glb')
    const opened = await openRig(source)
    const original = opened.parser.json
    const joints = (json: typeof original) =>
      json.extensions.VRMC_springBone.springs
        .map((s: { joints: { node: number }[] }) => s.joints.map((j) => json.nodes[j.node].name).join('/'))
        .sort()
    expect(joints(original).length).toBeGreaterThan(5)
    const baked = new File([await exportTake(source, swing)], 'recording.glb')
    const recording = await openRig(baked)
    expect(recording.parser.json.extensions?.VRMC_springBone).toBeUndefined()
    const morphs = recording.animations[0].tracks
      .filter((t) => t.name.endsWith('morphTargetInfluences'))
      .map((t) => t.name.split('.')[0])
      .sort()
    // Three independent garment recordings plus the actor's face channels.
    expect(morphs).toEqual([
      'EyeLeft',
      'EyeRight',
      'Studio_Cape',
      'Wolf3D_Head',
      'Wolf3D_Outfit_Bottom',
      'Wolf3D_Outfit_Top',
      'Wolf3D_Teeth'
    ])
    const compactFile = new File([await exportTake(baked, walk, undefined, 'compact')], 'compact.glb')
    const compact = await openRig(compactFile)
    expect(compact.asset.copyright).toBe(original.asset.copyright)
    expect(compact.scene.userData.companionClothSolver).toEqual(opened.scene.userData.companionClothSolver)
    expect(compact.parser.json.extensions?.VRMC_springBone).toBeUndefined()
    const take = compact.animations[0]
    const channels = take.tracks.filter((t) => t.name.endsWith('morphTargetInfluences'))
    expect(channels.map((t) => t.name.split('.')[0]).sort()).toEqual(morphs)
    for (const name of ['Studio_Cape', 'Wolf3D_Outfit_Top', 'Wolf3D_Outfit_Bottom']) {
      const mesh = compact.scene.getObjectByName(name) as SkinnedMesh
      const weights = channels.find((t) => t.name === name + '.morphTargetInfluences')!
      expect(weights.getValueSize()).toBe(8)
      expect(weights.times.at(-1)).toBeCloseTo(take.duration)
      expect(new Set(weights.values).size).toBeGreaterThan(1)
      expect(mesh.geometry.morphAttributes.normal).toHaveLength(8)
    }
    const solver = activateCloth(compact)
    expect(compact.animations[0].tracks.filter((t) => t.name.endsWith('morphTargetInfluences'))).toHaveLength(4)
    const cape = capeOf(compact.scene).geometry.attributes.position
    const rest = cape.array.slice()
    solver.update(1 / 60)
    compact.scene.getObjectByName('Hips')!.position.x += 0.1
    solver.update(1 / 60)
    expect(cape.array).not.toEqual(rest)
    solver.reset()
    expect(cape.array).toEqual(rest)
    const mobile = await openRig(new File([await exportTake(baked, walk, undefined, true)], 'live.glb'))
    expect(mobile.asset.copyright).toBe(original.asset.copyright)
    expect(mobile.scene.userData.companionClothSolver).toEqual(opened.scene.userData.companionClothSolver)
    expect(joints(mobile.parser.json)).toEqual(joints(original))
    expect(mobile.parser.json.nodes).toHaveLength(original.nodes.length)
    expect(capeOf(mobile.scene).geometry.attributes.position.array).toEqual(
      capeOf(opened.scene).geometry.attributes.position.array
    )
    expect(capeOf(mobile.scene).morphTargetInfluences).toBeUndefined()
    expect(mobile.animations).toHaveLength(1)
    const hips = (file: typeof mobile) => file.animations[0].tracks.find((t) => t.name === 'Hips.position')!.values
    expect(hips(mobile)).not.toEqual(hips(recording))
    expect(activateCloth(mobile).breeze).toBe(60)
    expect(assembly).toHaveBeenCalledTimes(1)
  } finally {
    assembly.mockRestore()
    vi.unstubAllGlobals()
  }
}, 30000)
