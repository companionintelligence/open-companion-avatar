import { Bone, LoadingManager, MeshStandardMaterial, Scene, SkinnedMesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { markFittedTop } from '../src/fabric'
import { releaseHuman } from '../src/human'

type Parts = {
  scenes: {
    nodes: number[]
    extras?: { captureRig?: { version: number; height: number; views: number; outfit?: unknown; credit?: string } }
  }[]
  buffers: { byteLength: number }[]
  bufferViews: { buffer: number; byteOffset?: number; byteLength: number }[]
  images: { bufferView: number; mimeType: string }[]
  extensionsUsed?: string[]
  accessors: { count: number; sparse?: unknown }[]
  nodes: { name: string; children?: number[]; mesh?: number }[]
  skins: { joints: number[] }[]
  meshes: { primitives: { attributes: { POSITION: number }; targets?: unknown[] }[] }[]
  animations: { name: string; channels: unknown[] }[]
}

const invalid = 'Choose an original GLB saved from Workshop Photo.'
const dressed = 'Open the original photo GLB to change clothes. This file already has an outfit.'
function check(condition: unknown): asserts condition {
  if (!condition) throw Error(invalid)
}

// Restrict the loader to the self-contained format produced by Photo. Check
// every resource declaration before GLTFLoader sees the bytes. The PNG and all
// geometry share a single binary chunk. No network or sidecar files are used.
function inspect(bytes: ArrayBuffer) {
  const view = new DataView(bytes)
  const word = (offset: number) => view.getUint32(offset, true)
  check(word(0) === 0x46546c67 && word(4) === 2 && word(8) === bytes.byteLength && word(16) === 0x4e4f534a)
  const start = 20 + word(12)
  check(start < 4 * 1024 * 1024 && start + 8 + word(start) === bytes.byteLength && word(start + 4) === 0x004e4942)
  const text = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes, 20, word(12)))
  const doc: Parts = JSON.parse(text, (key, value) => {
    check(!['uri', '__proto__', 'constructor', 'prototype'].includes(key))
    return value
  })
  const rig = doc.scenes[0]?.extras?.captureRig
  check(
    doc.scenes.length === 1 &&
      rig?.version === 1 &&
      Number.isFinite(rig.height) &&
      rig.height >= 0.75 &&
      rig.height <= 2.6
  )
  check(Number.isInteger(rig.views) && (rig.views === 1 || (rig.views >= 4 && rig.views <= 24)))
  check(rig.credit === undefined || (typeof rig.credit === 'string' && rig.credit.length <= 200))
  if (rig.outfit) throw Error(dressed)
  check(doc.extensionsUsed?.every((e) => e === 'VRMC_springBone') ?? true)
  check(doc.buffers.length === 1 && Math.abs(doc.buffers[0].byteLength - word(start)) < 4)
  check(doc.bufferViews.length <= 1024 && doc.images.length === 1)
  let total = 0
  for (const part of doc.bufferViews) {
    const offset = part.byteOffset ?? 0
    check(
      part.buffer === 0 &&
        Number.isInteger(offset) &&
        offset >= 0 &&
        Number.isInteger(part.byteLength) &&
        part.byteLength > 0 &&
        offset + part.byteLength <= word(start)
    )
    total += part.byteLength
  }
  check(total <= word(start))
  const image = doc.images[0]
  const png = doc.bufferViews[image.bufferView]
  const header = start + 8 + (png.byteOffset ?? 0)
  check(
    image.mimeType === 'image/png' &&
      png.byteLength >= 24 &&
      view.getUint32(header) === 0x89504e47 &&
      view.getUint32(header + 12) === 0x49484452
  )
  check([16, 20].every((i) => view.getUint32(header + i) > 0 && view.getUint32(header + i) <= 4096))
  check(
    doc.accessors.length <= 1024 &&
      doc.accessors.every((a) => !a.sparse && Number.isInteger(a.count) && a.count > 0 && a.count <= 2_000_000)
  )
  check(doc.nodes.length <= 96 && new Set(doc.nodes.map((n) => n.name)).size === doc.nodes.length)
  // The original rig is a tree of bones and a few separate root meshes.
  // Reject cycles, duplicate roots and orphaned nodes before creating objects.
  const seen = new Set<number>()
  function visit(i: number) {
    check(Number.isInteger(i) && i >= 0 && i < doc.nodes.length && !seen.has(i))
    seen.add(i)
    const node = doc.nodes[i]
    check(typeof node.name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(node.name))
    for (const child of node.children ?? []) visit(child)
  }
  for (const root of doc.scenes[0].nodes) visit(root)
  check(seen.size === doc.nodes.length)
  check(doc.meshes.length >= 2 && doc.meshes.length <= 4)
  check(doc.skins.length <= 4 && doc.skins.every((s) => s.joints.length <= 96 && s.joints.every((i) => seen.has(i))))
  for (const mesh of doc.meshes) {
    const p = mesh.primitives[0]
    const targets = p.targets?.length ?? 0
    check(
      mesh.primitives.length === 1 &&
        targets <= 80 &&
        doc.accessors[p.attributes.POSITION].count * (targets + 1) <= 4_000_000
    )
  }
  check(doc.animations.length >= 3 && doc.animations.length <= 5)
  check(new Set(doc.animations.map((a) => a.name)).size === doc.animations.length)
  check(['Idle', 'Walk', 'Wave'].every((name) => doc.animations.some((a) => a.name === name)))
  check(
    doc.animations.every((a) => ['Idle', 'Walk', 'Wave', 'Talk', 'Voice'].includes(a.name) && a.channels.length <= 64)
  )
}

export async function reopenPhoto(file: File): Promise<Scene> {
  if (file.size > 96 * 1024 * 1024) throw Error('Choose a photo GLB up to 96 MB.')
  const scene = new Scene()
  try {
    const bytes = await file.arrayBuffer()
    inspect(bytes)
    const manager = new LoadingManager()
    manager.setURLModifier((url) => {
      check(url.startsWith('blob:'))
      return url
    })
    const gltf = await new GLTFLoader(manager).parseAsync(bytes, '')
    // The loader returns a Group. Move its children directly onto a Scene so
    // the skeleton and skinned meshes remain roots on the next glTF export.
    scene.name = 'Photo avatar'
    scene.userData.captureRig = gltf.scene.userData.captureRig
    scene.animations = gltf.animations
    scene.add(...gltf.scene.children)
    for (const id of ['CapturedBody', 'Wolf3D_Outfit_Top']) {
      const part = scene.getObjectByName(id)
      check(part instanceof SkinnedMesh && part.material instanceof MeshStandardMaterial && part.material.map)
      const { position, normal, uv, skinWeight, skinIndex } = part.geometry.attributes
      check(part.geometry.index && [normal, uv, skinWeight, skinIndex].every((a) => a.count === position.count))
      check(
        [
          'Hips',
          'Spine',
          'Spine1',
          'Spine2',
          'Head',
          'LeftArm',
          'RightArm',
          'LeftForeArm',
          'RightForeArm',
          'LeftHand',
          'RightHand'
        ].every((name) => part.skeleton.getBoneByName(name) instanceof Bone)
      )
    }
    const face = scene.getObjectByName('CapturedFace')
    if (face) check(face instanceof SkinnedMesh && face.morphTargetDictionary?.jawOpen !== undefined)
    else scene.userData.captureRig.face = 'none'
    markFittedTop(scene)
    scene.updateMatrixWorld(true)
    return scene
  } catch (error) {
    releaseHuman(scene)
    if (error instanceof Error && error.message === dressed) throw error
    throw Error(invalid)
  }
}
