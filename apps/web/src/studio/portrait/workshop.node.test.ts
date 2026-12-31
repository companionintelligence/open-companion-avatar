import { createAvatar, disposeAvatar, exportGlb, people, starter } from '@ci-avatar/creator'
import {
  Bone,
  CylinderGeometry,
  DataTexture,
  Group,
  Mesh,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  Float32BufferAttribute,
  Uint16BufferAttribute,
  Vector3
} from 'three'
import { sparseExpressions } from '@ci-avatar/creator/fabric'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { afterEach, expect, it, vi } from 'vitest'
import { privateModel } from '../privateModel'
import { attachPortrait } from './rig'

// A synthetic metre-scale V4 test rig. Its wide, low bust would cut through
// the shirt if the adapter kept the entire mesh.
function portrait() {
  const root = new Group()
  function joint(name: string, x: number, y: number, z: number) {
    const bone = new Bone()
    bone.name = 'rig_' + name
    bone.position.set(x, y, z)
    root.add(bone)
    return bone
  }
  const left = joint('left_eye', 0.029, 0.035, 0.041)
  const right = joint('right_eye', -0.029, 0.035, 0.041)
  const joints = [joint('still', 0, -0.18, -0.04), joint('neck', 0, -0.11, -0.04), joint('head', 0, 0, 0), left, right]
  root.updateMatrixWorld()
  const geometry = new CylinderGeometry(0.045, 0.08, 0.32, 32, 64, true).translate(0, -0.066, -0.04)
  const count = geometry.attributes.position.count
  const indices = new Uint16BufferAttribute(count * 4, 4)
  const weights = new Float32BufferAttribute(count * 4, 4)
  for (let i = 0; i < count; i++) {
    indices.setX(i, geometry.attributes.position.getY(i) > -0.07 ? 2 : 0)
    weights.setX(i, 1)
  }
  geometry.setAttribute('skinIndex', indices)
  geometry.setAttribute('skinWeight', weights)
  const skin = new SkinnedMesh(geometry, new MeshStandardMaterial({ name: 'skin' }))
  root.add(skin)
  skin.bind(new Skeleton(joints))
  skin.morphTargetDictionary = { blink: 0, smile: 1, jaw: 2 }
  skin.morphTargetInfluences = [0, 0, 0]
  return { root, left, right, skin }
}

function reader() {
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
afterEach(() => vi.unstubAllGlobals())

const centre = (left: Bone, right: Bone) =>
  left.getWorldPosition(new Vector3()).lerp(right.getWorldPosition(new Vector3()), 0.5)

it('reopens a detailed Workshop GLB and attaches the head while leaving wardrobe and hands visible', async () => {
  reader()
  const recipe = { ...people[0].recipe, glasses: true }
  const sourceScene = createAvatar(recipe)
  // The Node test has no canvas. Keep all geometry, rig, targets and extras.
  sourceScene.traverse((node) => {
    if (node instanceof Mesh) {
      node.material.map = node.material.roughnessMap = node.material.metalnessMap = null
    }
  })
  const writer = new GLTFExporter()
  sparseExpressions(writer)
  const input = (await writer.parseAsync(sourceScene, { binary: true })) as ArrayBuffer
  disposeAvatar(sourceScene)
  const source = await privateModel(new Blob([input]))
  expect(source.workshop).toBe(true)
  expect(source.recipe).toEqual(recipe)
  expect(source.fitted).toBe(false)
  const { scene } = await new GLTFLoader().parseAsync(input, '')
  const host = scene.getObjectByName('Expression') as SkinnedMesh
  const { root, left, right, skin } = portrait()
  const material = host.material as MeshStandardMaterial
  // A cooler body atlas and a warmer V4 atlas, already in linear light.
  material.map = new DataTexture(Uint8Array.of(92, 84, 72, 255), 1, 1)
  skin.material.map = new DataTexture(Uint8Array.of(110, 84, 53, 255), 1, 1)
  const bust = skin.geometry
  const original = host.geometry
  const scalp = scene.getObjectByName('HairRoots')!
  const hidden = ['Eyes', 'Brows', 'Mouth', 'Lashes', 'HairStrands', 'HairFibres', 'HairWisps', 'Glass', 'Frames']
  scalp.visible = false
  scene.rotation.y = 0.72
  scene.scale.setScalar(1.1)
  const driver = host.skeleton.getBoneByName('Head')!
  driver.rotateY(0.43)
  const rig = attachPortrait(scene, root)
  for (const name of hidden) expect(scene.getObjectByName(name)!.visible, name).toBe(false)
  expect(scene.getObjectByName('Wardrobe')!.visible).toBe(true)
  expect(host.visible).toBe(true)
  const adjusted = host.material as MeshStandardMaterial
  expect(adjusted).not.toBe(material)
  expect(adjusted.color.r).toBeGreaterThan(material.color.r)
  expect(adjusted.color.b).toBeLessThan(material.color.b)
  expect(adjusted.map).toBe(material.map)
  expect(host.geometry).not.toBe(original)
  const bodyIndex = new Set(host.geometry.index!.array)
  const p = original.attributes.position
  let fingers = 0
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > rig.height - 0.09 && bodyIndex.has(i)) throw Error('Old face still drawn')
    if (Math.abs(p.getX(i)) > 0.56 && bodyIndex.has(i)) fingers++
  }
  expect(fingers).toBeGreaterThan(100)
  expect(skin.geometry.index!.count).toBeLessThan(bust.index!.count)
  host.morphTargetInfluences![host.morphTargetDictionary!.eyeBlinkRight] = 0.8
  host.morphTargetInfluences![host.morphTargetDictionary!.mouthSmileLeft] = 0.9
  host.morphTargetInfluences![host.morphTargetDictionary!.viseme_aa] = 1
  driver.rotateZ(-0.32)
  rig.update()
  const eyes = centre(host.skeleton.getBoneByName('LeftEye')!, host.skeleton.getBoneByName('RightEye')!)
  expect(eyes.distanceTo(centre(left, right))).toBeLessThan(1e-5)
  expect(skin.morphTargetInfluences).toEqual([0.8, 0.45, 0.79])
  rig.dispose()
  expect(host.geometry).toBe(original)
  expect(host.material).toBe(material)
  expect(skin.geometry).toBe(bust)
  for (const name of hidden) expect(scene.getObjectByName(name)!.visible).toBe(true)
  expect(scalp.visible).toBe(false)
  expect(root.parent).toBeNull()
}, 20000)

it('rejects a marker on a stylized body and invalid joint data before mutating the scene', async () => {
  reader()
  const source = await privateModel(new Blob([await exportGlb(starter('person'))]))
  expect(source.workshop).toBe(false)
  expect(source.recipe).toBeUndefined()
  const body = createAvatar(people[1].recipe)
  const { root, skin } = portrait()
  const face = body.getObjectByName('Expression') as SkinnedMesh
  const before = [face.geometry, skin.geometry]
  try {
    body.getObjectByName('RightEye')!.name = 'Other'
    expect(() => attachPortrait(body, root)).toThrow()
    expect(root.parent).toBeNull()
    expect(body.getObjectByName('Eyes')!.visible).toBe(true)
    expect(face.geometry).toBe(before[0])
    expect(skin.geometry).toBe(before[1])
  } finally {
    disposeAvatar(body)
  }
})

it.each(people.slice(1))(
  'fits $name on the Studio wardrobe path without stretching the collar during a head turn',
  ({ recipe }) => {
    const body = createAvatar(recipe)
    body.getObjectByName('Wardrobe')!.name = 'Wolf3D_Outfit_Top'
    const { root, skin } = portrait()
    const face = body.getObjectByName('Expression') as SkinnedMesh
    const rig = attachPortrait(body, root)
    try {
      body.updateMatrixWorld(true)
      function ring(part: SkinnedMesh, name: string) {
        const { position, skinIndex, skinWeight } = part.geometry.attributes
        const bone = part.skeleton.bones.findIndex((b) => b.name === name)
        const points = []
        for (const index of new Set(part.geometry.index!.array)) {
          if (skinIndex.getX(index) !== bone || skinWeight.getX(index) !== 1) continue
          const p = new Vector3().fromBufferAttribute(position, index)
          points.push(part.applyBoneTransform(index, p).applyMatrix4(part.matrixWorld))
        }
        return points
      }
      const upper = ring(skin, 'rig_neck')
      const lower = ring(face, 'Neck')
      expect(upper.length).toBeGreaterThan(24)
      expect(lower.length).toBeGreaterThan(24)
      // The two cuffs overlap across a shared section of the animated neck.
      expect(Math.max(...lower.map((v) => v.y)) - Math.min(...upper.map((v) => v.y))).toBeGreaterThan(0.015)
      face.skeleton.getBoneByName('Head')!.rotation.set(0.32, -0.52, 0.14)
      rig.update()
      body.updateMatrixWorld(true)
      const moved = ring(skin, 'rig_neck')
      expect(Math.max(...upper.map((p, i) => p.distanceTo(moved[i])))).toBeLessThan(1e-5)
    } finally {
      rig.dispose()
      disposeAvatar(body)
    }
  },
  15000
)
