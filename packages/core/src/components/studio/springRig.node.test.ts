import { readFileSync } from 'node:fs'
import { VRMSpringBoneLoaderPlugin, type VRMSpringBoneManager } from '@pixiv/three-vrm'
import {
  AnimationClip,
  AnimationMixer,
  Bone,
  Mesh,
  MeshStandardMaterial,
  Scene,
  SkinnedMesh,
  Texture,
  Vector3,
  VectorKeyframeTrack
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { expect, it, vi } from 'vitest'
import { assemble } from './assemble'
import { start } from './design'
import { prepareExport } from './exportModel'
import { attachCloth } from './liveCloth'
import { addSpringRig, registerSpringRig } from './springRig'

it('simulates skinned garments on a new animation with the independent Pixiv spring loader', async () => {
  const design = { ...start, cape: true, height: 52 }
  const { gltf } = await assemble(design, async (loader, path) => {
    loader.register(() => ({ name: 'EXT_texture_webp', loadTexture: () => Promise.resolve(new Texture()) }))
    return loader.parseAsync(
      Uint8Array.from(readFileSync(new URL('../../../../..' + path, import.meta.url))).buffer,
      ''
    )
  })
  const root = new Scene()
  root.add(gltf.scene)
  root.traverse((o) => {
    if (o instanceof Mesh) o.material = new MeshStandardMaterial()
  })
  prepareExport(root, design)
  const exporter = new GLTFExporter()
  addSpringRig(root, design, exporter)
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
  try {
    const bytes = (await exporter.parseAsync(root, { binary: true, trs: true })) as ArrayBuffer
    const basic = await new GLTFLoader().parseAsync(bytes, '')
    const loader = new GLTFLoader().register((parser) => new VRMSpringBoneLoaderPlugin(parser))
    const live = await loader.parseAsync(bytes, '')
    const springs = live.userData.vrmSpringBoneManager as VRMSpringBoneManager
    expect(springs.joints.size).toBeGreaterThan(20)
    const ext = live.parser.json.extensions.VRMC_springBone
    // A group can only depend on earlier strips. Cyclic spring dependencies
    // cause runtimes to fall back to the previous pose or skip a joint.
    const owners = new Map<number, number>()
    const contacts = new Set<string>()
    for (const [i, spring] of ext.springs.entries()) {
      for (const joint of spring.joints) owners.set(joint.node, i)
      for (const group of spring.colliderGroups ?? [])
        for (const index of ext.colliderGroups[group].colliders) {
          const collider = ext.colliders[index]
          if (!collider.shape.capsule) continue
          expect(owners.get(collider.node)).toBeLessThan(i)
          const garment = spring.name.split('_')[0]
          expect(ext.springs[owners.get(collider.node)!].name.split('_')[0]).toBe(garment)
          contacts.add(garment)
        }
    }
    expect([...contacts].sort()).toEqual(['Cape', 'Shirt', 'Trouser'])
    expect(live.animations).toHaveLength(0)
    const hip = live.scene.getObjectByName('Hips')!.position
    const clip = new AnimationClip('New take', 1, [
      new VectorKeyframeTrack(
        'Hips.position',
        [0, 0.35, 1],
        [...hip.toArray(), hip.x + 0.5, hip.y, hip.z, ...hip.toArray()]
      )
    ])
    const mixers = [live, basic].map(({ scene }) => {
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(clip).play()
      return mixer
    })
    function difference(name: string) {
      const [a, b] = [live, basic].map(({ scene }) => scene.getObjectByName(name) as SkinnedMesh)
      let max = 0
      for (let i = 0; i < a.geometry.attributes.position.count; i++)
        max = Math.max(max, a.getVertexPosition(i, new Vector3()).distanceTo(b.getVertexPosition(i, new Vector3())))
      return max
    }
    const garments = ['Studio_Cape', 'Wolf3D_Outfit_Top', 'Wolf3D_Outfit_Bottom']
    for (const name of garments) expect(difference(name)).toBeLessThan(1e-5)
    for (let frame = 0; frame < 14; frame++) {
      mixers.forEach((m) => m.update(1 / 60))
      basic.scene.updateMatrixWorld(true)
      live.scene.updateMatrixWorld(true)
      springs.update(1 / 60)
      live.scene.updateMatrixWorld(true)
    }
    for (const name of garments) expect(difference(name), name).toBeGreaterThan(0.001)
    expect(difference('Wolf3D_Body')).toBeLessThan(1e-5)
    expect(attachCloth(basic.scene).fabric).toBe(design.fabric ?? 'Cotton')
  } finally {
    vi.unstubAllGlobals()
  }
})

it('separates folding hems in an independent loader with only the GLB and a replacement pose', async () => {
  const scene = new Scene()
  const chains = ['Shirt_Left', 'Shirt_Right'].map((name, i) => {
    const anchor = new Bone()
    anchor.name = 'Anchor' + i
    anchor.position.x = i * 0.09
    const stem = new Bone(),
      tip = new Bone()
    stem.name = name + '_0'
    tip.name = name + '_1'
    tip.position.y = -0.2
    stem.add(tip)
    anchor.add(stem)
    scene.add(anchor)
    return { name, joints: [stem, tip], cape: false }
  })
  const exporter = new GLTFExporter()
  registerSpringRig(scene, { fabric: 'Cotton' }, exporter, chains)
  const json = await exporter.parseAsync(scene, { trs: true })
  const loader = new GLTFLoader().register((parser) => new VRMSpringBoneLoaderPlugin(parser))
  const live = await loader.parseAsync(JSON.stringify(json), '')
  const springs = live.userData.vrmSpringBoneManager as VRMSpringBoneManager
  const left = live.scene.getObjectByName('Shirt_Left_1')!
  const right = live.scene.getObjectByName('Shirt_Right_1')!
  const spacing = () => left.getWorldPosition(new Vector3()).distanceTo(right.getWorldPosition(new Vector3()))
  expect(spacing()).toBeCloseTo(0.09, 4)
  for (let i = 1; i <= 100; i++) {
    // Endpoints would overlap within four millimetres without collision.
    live.scene.getObjectByName('Anchor1')!.position.x = 0.09 - 0.086 * Math.min(1, i / 50)
    live.scene.updateMatrixWorld(true)
    springs.update(1 / 60)
  }
  expect(spacing()).toBeGreaterThan(0.018)
  expect(spacing()).toBeLessThan(0.05)
})
