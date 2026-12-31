import {
  AnimationClip,
  AnimationMixer,
  Bone,
  Mesh,
  type MeshPhysicalMaterial,
  Quaternion,
  QuaternionKeyframeTrack,
  Scene,
  SkinnedMesh,
  Vector3,
} from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { expect, it, vi } from 'vitest'
import {
  cuts,
  people,
  animationClips,
  createAvatar,
  disposeAvatar,
  updateHair,
  bakeHairMotion,
  registerHairSprings,
  sparseExpressions,
  isRecipe,
} from './index'
import type { Portrait } from './portraits'

function design(cut: Portrait['cut'], hairMotion = 65) {
  const r = people[0].recipe
  return { ...r, hairMotion, portrait: { ...r.portrait!, cut } }
}
function delta(mesh: SkinnedMesh, i: number, point = new Vector3()) {
  const { position } = mesh.geometry.attributes
  const rest = point.fromBufferAttribute(position, i)
  return mesh.applyBoneTransform(i, rest).distanceTo(new Vector3().fromBufferAttribute(position, i))
}

it.each(cuts.filter((c) => c !== 'none'))(
  'pins %s roots, moves cards and fibres and settles after wind',
  (cut) => {
    const scene = createAvatar(design(cut))
    const moving = ['HairStrands', 'HairFibres', 'HairWisps'].map(
      (n) => scene.getObjectByName(n) as SkinnedMesh,
    )
    const surface = scene.getObjectByName('Expression') as SkinnedMesh
    expect(surface.skeleton.bones).toHaveLength(64)
    expect(moving[0].skeleton).toBe(moving[1].skeleton)
    expect(moving[0].skeleton).not.toBe(surface.skeleton)
    expect(moving[0].skeleton.bones.length).toBeLessThanOrEqual(97)
    updateHair(scene, 0, true)
    for (let i = 1; i <= 30; i++) updateHair(scene, i / 60, false, 18)
    scene.updateMatrixWorld(true)
    for (const mesh of moving) {
      const { position, skinWeight, skinIndex } = mesh.geometry.attributes
      expect(skinWeight.array).toBeInstanceOf(Uint8Array)
      const probe = new Vector3()
      let shifted = 0,
        peak = 0,
        pinned = 0,
        drift = 0,
        weightError = 0
      for (let i = 0; i < position.count; i++) {
        const displacement = delta(mesh, i, probe)
        const k = 4 * i
        const norm =
          skinWeight.array[k] +
          skinWeight.array[k + 1] +
          skinWeight.array[k + 2] +
          skinWeight.array[k + 3]
        weightError = Math.max(weightError, Math.abs(norm - 255))
        if (skinWeight.getX(i) === 1) {
          drift = Math.max(drift, displacement)
          pinned++
        }
        if (displacement > 1e-5) shifted++
        peak = Math.max(peak, displacement)
      }
      expect(weightError).toBe(0)
      expect(skinIndex.array.every((n) => n < mesh.skeleton.bones.length)).toBe(true)
      expect(pinned).toBeGreaterThan(1000)
      expect(drift).toBeLessThan(1e-6)
      expect(shifted).toBeGreaterThan(1000)
      expect(peak).toBeGreaterThan(cut === 'waves' ? 0.009 : 0.0002)
      expect(peak).toBeLessThan(0.105)
    }
    for (let i = 31; i <= 180; i++) updateHair(scene, i / 60)
    expect(
      moving[0].skeleton.bones
        .slice(1)
        .every((b) => b.quaternion.angleTo(new Quaternion()) < 0.0003),
    ).toBe(true)
    disposeAvatar(scene)
  },
)

it('lets individual fibres on one guide bend differently while roots and the export pose stay pinned', () => {
  const scene = createAvatar(design('waves', 100))
  const mesh = scene.getObjectByName('HairFibres') as SkinnedMesh
  const { position, skinWeight, skinIndex } = mesh.geometry.attributes
  const bind = position.array.slice()
  updateHair(scene, 0, true)
  for (let i = 1; i <= 18; i++) updateHair(scene, i / 60, false, 16)
  const tips = new Map<number, Vector3>()
  let spread = 0,
    count = 0,
    peak = 0
  const offset = (i: number) =>
    new Vector3().fromBufferAttribute(position, i).sub(new Vector3().fromArray(bind, 3 * i))
  for (let i = 0; i < position.count; i += 3) {
    if (skinWeight.getX(i) === 1 && offset(i).lengthSq() !== 0) throw Error('Detached root')
    if (i + 3 < position.count && skinWeight.getX(i + 3) !== 1) continue
    const id = skinIndex.getZ(i)
    const tip = offset(i)
    if (!id) continue
    if (tips.has(id)) spread = Math.max(spread, tip.distanceTo(tips.get(id)!))
    tips.set(id, tip)
    if (tip.length() > 0.00001) count++
    peak = Math.max(peak, tip.length())
    if (tip.distanceTo(offset(i + 1)) > 1e-6) throw Error('Split tip ring')
  }
  expect(count).toBeGreaterThan(500)
  expect(spread).toBeGreaterThan(0.0005)
  expect(peak).toBeLessThan(0.005)
  updateHair(scene, 0, true)
  expect(position.array.every((n, i) => n === bind[i])).toBe(true)
  animationClips(scene)
  expect(position.array.every((n, i) => n === bind[i])).toBe(true)
  disposeAvatar(scene)
})

it('resets on scrubs and extreme jumps and leaves a locked groom static', () => {
  const scene = createAvatar(design('waves', 100))
  const moving = scene.getObjectByName('HairFibres') as SkinnedMesh
  const head = scene.getObjectByName('Head') as Bone
  const angle = () =>
    Math.max(...moving.skeleton.bones.slice(1).map((b) => b.quaternion.angleTo(new Quaternion())))
  updateHair(scene, 0, true)
  head.rotation.y = 0.27
  updateHair(scene, 1 / 60)
  expect(angle()).toBeGreaterThan(0.01)
  updateHair(scene, 0)
  expect(angle()).toBeLessThan(1e-6)
  head.position.x += 1.2
  updateHair(scene, 1 / 60)
  expect(angle()).toBeLessThan(1e-6)
  updateHair(scene, 2 / 60, false, 10)
  updateHair(scene, 0, true)
  expect(angle()).toBeLessThan(1e-6)
  updateHair(scene, 0, false, 18)
  expect(angle()).toBeGreaterThan(0.01)
  const held = angle()
  updateHair(scene, 0, false, 18)
  expect(angle()).toBe(held)
  disposeAvatar(scene)
  const locked = createAvatar(design('waves', 0))
  expect(locked.getObjectByName('HairFibres')).toBeInstanceOf(Mesh)
  expect(locked.getObjectByName('HairFibres')).not.toBeInstanceOf(SkinnedMesh)
  expect(isRecipe(design('crop', 101))).toBe(false)
  disposeAvatar(locked)
})

it('exports standard joint rotations and responds to a new motion after GLB reload', async () => {
  const r = design('waves')
  const scene = createAvatar(r)
  scene.traverse((o) => {
    if (o instanceof Mesh) {
      o.material.map = null
      o.material.roughnessMap = null
      o.material.metalnessMap = null
    }
  })
  const clip = animationClips(scene).find((c) => c.name === 'Walk')!
  const keyed = (c: AnimationClip) => c.tracks.filter((t) => t.name.startsWith('HairGuide'))
  expect(keyed(clip).length).toBeGreaterThan(6)
  const turn = new QuaternionKeyframeTrack(
    'Head.quaternion',
    [0, 0.3, 0.6],
    [0, 0, 0, 1, 0, Math.sin(0.3), 0, Math.cos(0.3), 0, 0, 0, 1],
  )
  const take = new AnimationClip('Take', 0.6, [turn])
  const recorded = bakeHairMotion(scene, take, 8)
  expect(keyed(take)).toHaveLength(0)
  expect(keyed(recorded).length).toBeGreaterThan(6)
  expect(bakeHairMotion(scene, recorded)).toBe(recorded)
  vi.stubGlobal(
    'FileReader',
    class {
      result?: ArrayBuffer
      onloadend?: () => void
      async readAsArrayBuffer(blob: Blob) {
        this.result = await blob.arrayBuffer()
        this.onloadend?.()
      }
    },
  )
  try {
    for (const live of [false, true]) {
      const exporter = new GLTFExporter()
      sparseExpressions(exporter)
      if (live) registerHairSprings(exporter, r)
      const bytes = (await exporter.parseAsync(scene, {
        binary: true,
        trs: true,
        animations: live ? [take] : [clip, recorded],
      })) as ArrayBuffer
      const { scene: root, animations, parser } = await new GLTFLoader().parseAsync(bytes, '')
      const hair = root.getObjectByName('HairFibres') as SkinnedMesh
      const locks = root.getObjectByName('HairStrands') as SkinnedMesh
      expect(parser.json.extensionsUsed).toContain('KHR_materials_anisotropy')
      expect((locks.material as MeshPhysicalMaterial).anisotropy).toBeGreaterThan(0.5)
      expect(locks.geometry.attributes.tangent.count).toBe(locks.geometry.attributes.position.count)
      const wisps = root.getObjectByName('HairWisps') as SkinnedMesh
      expect(wisps.skeleton.bones[1]).toBe(hair.skeleton.bones[1])
      const rest = wisps.geometry.attributes.position.array.slice()
      const strands = hair.geometry.attributes.position.array.slice()
      expect(hair.skeleton.bones[0].name).toBe('Head')
      expect(hair.geometry.attributes.skinWeight.normalized).toBe(true)
      expect((root.getObjectByName('Expression') as SkinnedMesh).skeleton.bones).toHaveLength(64)
      const motion = new AnimationMixer(root)
      motion.clipAction(animations.at(-1)!).play()
      if (live) {
        expect(parser.json.extensions.VRMC_springBone.springs.length).toBeGreaterThan(4)
        expect(keyed(animations[0])).toHaveLength(0)
        updateHair(root, 0, true)
      } else expect(keyed(animations[1]).length).toBe(keyed(recorded).length)
      for (let i = 1; i <= 12; i++) {
        motion.update(1 / 60)
        if (live) updateHair(root, i / 60)
      }
      expect(
        hair.skeleton.bones.slice(1).some((b) => b.quaternion.angleTo(new Quaternion()) > 0.01),
      ).toBe(true)
      expect(hair.geometry.attributes.position.array.some((v, i) => v !== strands[i])).toBe(live)
      expect(wisps.geometry.attributes.position.array.some((v, i) => v !== rest[i])).toBe(live)
      expect(wisps.geometry.attributes.position.getX(0)).toBe(rest[0])
      motion.stopAllAction()
      disposeAvatar(new Scene().add(root))
    }
  } finally {
    vi.unstubAllGlobals()
    disposeAvatar(scene)
  }
})
