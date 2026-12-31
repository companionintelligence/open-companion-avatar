import {
  AnimationClip,
  AnimationMixer,
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  MeshStandardMaterial,
  Quaternion,
  QuaternionKeyframeTrack,
  Scene,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3
} from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMSpringBoneLoaderPlugin, type VRMSpringBoneManager } from '@pixiv/three-vrm'
import { expect, it, vi } from 'vitest'
import { attachGroom, strandMesh } from './scanHairMesh'
import { hairRig, installHairGuides } from './hairRig'
import { bakeHair, liveHair, guideTrack } from './hairDynamics'
import { activateCloth, attachCloth, writeCloth } from './liveCloth'
import { registerSpringRig } from './springRig'
import { start } from './design'

function fixture() {
  const scene = new Scene(),
    head = new Bone(),
    hips = new Bone(),
    spine = new Bone()
  head.name = 'Head'
  hips.name = 'Hips'
  spine.name = 'Spine2'
  scene.add(hips)
  hips.add(spine)
  spine.add(head)
  head.position.y = 1.64
  scene.updateMatrixWorld()
  const bones = new Skeleton([hips, spine, head])
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute([-0.18, 1.08, 0, 0.18, 1.08, 0, 0, 1.4, 0], 3))
  g.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(12), 4))
  g.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4))
  g.setIndex([0, 1, 2])
  g.computeVertexNormals()
  for (const name of ['Wolf3D_Body', 'Wolf3D_Outfit_Top']) {
    const mesh = new SkinnedMesh(g.clone(), new MeshStandardMaterial())
    mesh.name = name
    scene.add(mesh)
    mesh.bind(bones)
  }
  const builder = strandMesh()
  for (let i = 0; i < 8; i++)
    builder.add(
      Array.from({ length: 6 }, (_, k) => ({
        point: new Vector3(0.018 * i - 0.063, 1.72 - k * 0.025, -0.087 - k * 0.004),
        normal: new Vector3(0, 0, -1),
        rgb: [44, 29, 13]
      })),
      0.00021,
      1
    )
  attachGroom(scene, builder.finish())
  const mesh = scene.getObjectByName('Studio_Strands') as SkinnedMesh
  mesh.material = new MeshStandardMaterial()
  scene.userData.companionScan = { version: 1, strands: 8 }
  writeCloth(scene, { ...start, breeze: 0, fabric: 'Cotton' })
  return { scene, mesh, head, bones }
}
const turn = () =>
  new AnimationClip('Turn', 0.5, [
    new QuaternionKeyframeTrack(
      'Head.quaternion',
      [0, 0.25, 0.5],
      [0, 0.8, 0].flatMap((a) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), a).toArray())
    )
  ])
function point(mesh: SkinnedMesh, i: number) {
  return mesh.getVertexPosition(i, new Vector3())
}

it('moves tips with head acceleration and wind, keeps roots and rings bound, and resets both solvers', () => {
  const { scene, mesh, head, bones } = fixture()
  const { chains } = hairRig(scene)!
  expect(chains.length).toBeGreaterThan(1)
  expect(scene.userData.companionHair).toMatchObject({ version: 1, guides: chains.length, strands: 8 })
  expect(bones.bones).toHaveLength(3)
  const size = mesh.skeleton.bones.length
  installHairGuides(scene)
  expect(mesh.skeleton.bones).toHaveLength(size)
  const solver = attachCloth(scene)
  const rest = point(mesh, 13)
  solver.update(1 / 60)
  head.rotation.y = 0.6
  solver.update(1 / 60)
  scene.updateMatrixWorld(true)
  const moving = point(mesh, 13),
    root = point(mesh, 0)
  const q = chains.flat().map((b) => b.quaternion.length())
  expect(q.every((x) => Math.abs(1 - x) < 1e-6)).toBe(true)
  solver.reset()
  expect(point(mesh, 13).distanceTo(moving)).toBeGreaterThan(0.001)
  expect(point(mesh, 0).distanceTo(root)).toBeLessThan(1e-7)
  head.rotation.y = 0
  scene.updateMatrixWorld(true)
  expect(point(mesh, 13).distanceTo(rest)).toBeLessThan(1e-7)
  solver.setFabric('Off')
  const run = (wind: number) => {
    solver.reset()
    solver.setBreeze(wind)
    for (let i = 0; i < 30; i++) solver.update(1 / 60)
    return point(mesh, 13)
  }
  const calm = run(0),
    windy = run(100)
  expect(windy.distanceTo(calm)).toBeGreaterThan(0.0005)
  expect(run(100).distanceTo(windy)).toBeLessThan(1e-7)
  expect(point(mesh, 1).distanceTo(point(mesh, 2))).toBeGreaterThan(0.0001)
  solver.reset()
  expect(point(mesh, 13).distanceTo(rest)).toBeLessThan(1e-7)
})

it('encodes spring groups and recorded rotations that can be replaced without doubling hair motion', async () => {
  const { scene, mesh } = fixture()
  const base = turn()
  const rig = hairRig(scene)!
  const before = point(mesh, 13)
  const clip = await bakeHair(scene, base, 45)
  expect(clip.tracks.filter((t) => guideTrack(t.name))).toHaveLength(rig.chains.length * 2)
  expect(base.tracks).toHaveLength(1)
  expect(point(mesh, 13).distanceTo(before)).toBeLessThan(1e-6)
  const second = await bakeHair(scene, clip, 45)
  expect(second.tracks.length).toBe(clip.tracks.length)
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
    const record = (await new GLTFExporter().parseAsync(scene, {
      trs: true,
      binary: true,
      animations: [clip]
    })) as ArrayBuffer
    const decoded = await new GLTFLoader().parseAsync(record, '')
    const replay = new AnimationMixer(decoded.scene)
    replay.clipAction(decoded.animations[0]).play()
    replay.update(0.15)
    const joint = hairRig(decoded.scene)!.chains[0][0]
    expect(Math.abs(joint.quaternion.w)).toBeLessThan(0.999999)
    replay.stopAllAction()
    const runtime = activateCloth(decoded)
    expect(decoded.animations[0].tracks.map((t) => t.name)).toEqual(['Head.quaternion'])
    expect(hairRig(decoded.scene)!.chains.length).toBe(rig.chains.length)
    runtime.reset()
    const writer = new GLTFExporter()
    registerSpringRig(scene, { fabric: 'Cotton' }, writer, [])
    const binary = (await writer.parseAsync(scene, { binary: true, trs: true })) as ArrayBuffer
    const loader = new GLTFLoader().register((parser) => new VRMSpringBoneLoaderPlugin(parser))
    const live = await loader.parseAsync(binary, '')
    expect(live.parser.json.extensions.VRMC_springBone.springs).toHaveLength(rig.chains.length)
    const springs = live.userData.vrmSpringBoneManager as VRMSpringBoneManager
    expect(springs.joints.size).toBe(rig.chains.length * 2)
    // Starting a replacement clip can translate the whole actor by metres.
    // Local guide directions should not flip on the first sample.
    live.scene.getObjectByName('Hips')!.position.x = 1.25
    live.scene.updateMatrixWorld(true)
    springs.update(1 / 60)
    expect(hairRig(live.scene)!.chains[0][0].quaternion.angleTo(new Quaternion())).toBeLessThan(0.05)
    const mixer = new AnimationMixer(live.scene)
    mixer.clipAction(turn()).play()
    for (let i = 0; i < 8; i++) {
      mixer.update(1 / 60)
      live.scene.updateMatrixWorld(true)
      springs.update(1 / 60)
    }
    expect(Math.abs(hairRig(live.scene)!.chains[0][0].quaternion.w)).toBeLessThan(0.999999)
  } finally {
    vi.unstubAllGlobals()
  }
})
it('rejects malformed guide references and leaves avatars without a groom alone', () => {
  expect(liveHair(new Scene())).toBeUndefined()
  const { scene } = fixture()
  scene.userData.companionHair.guides = 200
  expect(() => attachCloth(scene)).toThrow(/hair/)
})
